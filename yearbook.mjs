import fs from 'node:fs';
import {renderReport} from './report.mjs';
import {createProjectResolver} from './projects.mjs';
import {loadProjectIndex} from './project-index.mjs';
import path from 'node:path';
import os from 'node:os';
import {createZstdDecompress} from 'node:zlib';
import {StringDecoder} from 'node:string_decoder';

// JSONL uses LF or CRLF. U+2028 and U+2029 are valid inside JSON strings.
async function* jsonLines(input){
  const decoder=new StringDecoder('utf8');
  let pending='';
  for await(const chunk of input){
    const parts=decoder.write(chunk).split('\n');
    if(parts.length===1){pending+=parts[0];continue}
    yield pending+parts[0];
    for(let i=1;i<parts.length-1;i++)yield parts[i];
    pending=parts.at(-1);
  }
  pending+=decoder.end();
  if(pending)yield pending;
}
import {parseArgs} from 'node:util';
import {pipeline} from 'node:stream/promises';

const {values: opt} = parseArgs({options:{
  year:{type:'string'}, dir:{type:'string'}, name:{type:'string'},
  out:{type:'string'}, demo:{type:'boolean'}, help:{type:'boolean'},
  'show-projects':{type:'boolean'}, 'anonymous-projects':{type:'boolean'}
}});
if(opt.help){
  console.log('node yearbook.mjs [--year YYYY] [--name Alex] [--dir sessions] [--out report.html] [--anonymous-projects] [--demo]');
  process.exit(0);
}
const year=Number(opt.year || new Date().getFullYear());
if(!Number.isInteger(year)||year<2000||year>9999) throw Error('Expected --year YYYY');
const root=opt.dir || path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'sessions');
const d={year,name:opt.demo?'DEMO':(opt.name||'MY').trim().slice(0,24),demo:!!opt.demo,
  files:0,errors:0,num:0,sessions:0,days:{},hours:{},months:{},words:{},again:0,
  models:Object.create(null),projects:Object.create(null),projectSummary:{repositories:0,appProjects:0,directories:0,conversations:0,unassigned:0},tokens:[0,0,0],measured:0};
const words='怎么 为什么 继续 帮我 解释 检查 修复 代码 测试 调试 优化 设计 修改 生成 论文 公式 数据 翻译 分析 运行 安装 项目 部署 直接 学习 实验 复习 fix test build explain refactor debug review implement update create'.split(' ');
const seen=new Set(),projects=new Map(),sessions=new Set();
const home=opt.dir?(path.basename(path.resolve(root)).toLowerCase()==='sessions'?path.dirname(path.resolve(root)):null):path.dirname(root);
const projectIndex=await loadProjectIndex(opt.demo?null:home);
if(projectIndex.warnings.length)console.warn('部分本地项目资料无法读取，将使用其余资料识别项目。');
const resolveProject=createProjectResolver({index:projectIndex}),labels=new Set();
const pad=n=>String(n).padStart(2,'0');
const add=(obj,k)=>obj[k]=(obj[k]||0)+1;
function record(time,id,session,context,model,terms,again){
  if(time.getFullYear()!==year||seen.has(id)||model==='codex-auto-review')return;
  seen.add(id); sessions.add(session);
  d.num++;
  const month=time.getMonth()+1;
  add(d.days,pad(month)+'-'+pad(time.getDate()));
  add(d.months,month); add(d.hours,time.getHours());
  const hint={...context,session};
  const project=resolveProject(hint);
  if(project){
    if(!projects.has(project.key)){
      const base=!opt['anonymous-projects']?project.name+(project.kind==='directory'?'（工作目录）':''):'项目 '+pad(projects.size+1);
      let label=base,number=2;
      while(labels.has(label))label=base+'（'+(number++)+'）';
      labels.add(label);projects.set(project.key,label);
      d.projectSummary[project.kind==='repository'?'repositories':project.kind==='application'?'appProjects':'directories']++;
    }
    add(d.projects,projects.get(project.key));
  }else d.projectSummary[resolveProject.isOrdinary(hint)?'conversations':'unassigned']++;
  add(d.models,model||'未标记');
  for(const term of terms)add(d.words,term);
  if(again)d.again++;
}
function* logs(dir){
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
    const file=path.join(dir,item.name);
    if(item.isDirectory())yield* logs(file);
    else if(item.isFile()&&/\.jsonl(\.zst)?$/i.test(item.name))yield file;
  }
}
async function scan(file){
  const events=[],legacy=[],models=new Map(),contexts=new Map();
  let baseline=[0,0,0];
  let context={},session=file,current='',sub=false,seq=0,usage=[0,0,0],measured=false;
  function message(list,time,id,value){
    const text=String(value||'').split(/## My request[^:]*:/i).at(-1).trim().toLowerCase();
    list.push([time,id,words.filter(k=>text.includes(k)),text==='继续',context]);
  }
  async function read(input){
    for await(const line of jsonLines(input)){
      if(!line.trim())continue;
      let event;
      try{event=JSON.parse(line)}catch{d.errors++;continue}
      const {type,payload:p,timestamp}=event||{};
      if(!p)continue;
      const time=new Date(timestamp);
      if(type==='session_meta'){
        session=p.id||p.session_id||file; context={cwd:p.cwd||'',git:p.git};
        sub ||= p.source==='subagent'||!!p.source?.subagent;
      }
      if(type==='turn_context'){
        current=p.turn_id||'';
        if(p.cwd&&p.cwd!==context.cwd)context={cwd:p.cwd,git:p.git};
        else if(p.git)context={...context,git:p.git};
        if(current){models.set(current,p.model);contexts.set(current,context);}
      }
      if(type!=='event_msg')continue;
      if(p.type==='task_started')current=p.turn_id||'';
      if(p.type==='item_completed'&&p.item?.type==='UserMessage'){
        message(events,time,p.turn_id||p.item.id||current,(p.item.content||[]).map(x=>x?.text||'').join(' '));
      }
      if(p.type==='user_message')message(legacy,time,p.turn_id||current,p.message);
      const t=p.info?.total_token_usage;
      if(p.type==='token_count'&&t){
        const now=[t.input_tokens,t.cached_input_tokens,t.output_tokens].map(x=>Number(x)||0);
        if(time.getFullYear()<year)baseline=now;
        if(time.getFullYear()===year){
          measured=true;
          // Cumulative counters may roll back. Keep the final snapshot
          // minus the pre-year baseline instead of adding every rise.
          usage=now.map((v,i)=>Math.max(0,v-baseline[i]));
        }

      }
    }
  }
  const input=fs.createReadStream(file);
  if(file.endsWith('.zst'))await pipeline(input,createZstdDecompress(),read);
  else await pipeline(input,read);
  if(sub)return;
  const start=d.num;
  // A session can span a client upgrade. Keep completed events first so
  // the shared turn ID removes mirrored legacy messages, not older turns.
  // Unkeyed legacy entries cannot reliably be paired in mixed logs.
  const messages=events.length ? events.concat(legacy.filter(row=>row[1])) : legacy;
  for(const [time,id,terms,again,snapshot] of messages){
    record(time,id||session+'#'+(++seq),session,contexts.get(id)||snapshot,models.get(id),terms,again);
  }
  if(measured&&d.num>start){
    d.measured++;
    usage.forEach((v,i)=>d.tokens[i]+=v);
  }
}
if(opt.demo){
  let seed=42;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  for(let i=0;i<900;i++){
    const t=new Date(year,0,1+Math.floor(Math.sqrt(random())*360),Math.floor(7+random()*16));
    record(t,i,'s'+i%40,{cwd:'demo'+i%6,git:{repository_url:'https://example.invalid/demo/project-'+i%6+'.git'}},['model-A','model-B','model-C'][i%3],
      [words[Math.floor(random()**2*12)],words[12+i%7]],false);
  }
  d.tokens=[3200000,2510000,142000]; d.measured=d.files=40;
}else{
  if(!fs.existsSync(root))throw Error('找不到会话目录，请用 --dir 指定 sessions 文件夹。');
  for(const file of logs(root)){
    d.files++;
    try{await scan(file)}catch{d.errors++}
    if(d.files%50===0)console.log('已扫描',d.files);
  }
}
d.sessions=sessions.size;
if(d.errors)console.warn('无法解析的行或文件',d.errors);
if(!d.num)throw Error('没有找到该年度的用户消息，请检查 --year 和 --dir。');
const json=JSON.stringify(d).replaceAll('<','\\u003c').replaceAll('>','\\u003e');
const rendered=renderReport(d);
const replacements={__REPORT_DATA__:json,__REPORT_PAGES__:rendered.pages,__REPORT_INFO__:rendered.info,__REPORT_TITLE__:rendered.title,__REPORT_HEADER__:rendered.header};
const html=fs.readFileSync(new URL('template.html',import.meta.url),'utf8').replace(/__REPORT_(?:DATA|PAGES|INFO|TITLE|HEADER)__/g,key=>replacements[key]);
const out=opt.out||'output/'+(opt.demo?'demo':'yearbook-'+year)+'.html';
if(!out.endsWith('.html'))throw Error('Output must end in .html');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,html,{flag:'wx'});
console.log(out,d.num,'条消息',d.sessions,'个会话');
