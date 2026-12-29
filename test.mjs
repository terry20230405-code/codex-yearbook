import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {zstdCompressSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('yearbook.mjs',import.meta.url));
const event=(payload,type='event_msg',timestamp='2024-02-29T12:00:00')=>
  JSON.stringify({type,timestamp,payload});
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yearbook-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return (files,args=[])=>{
    for(const [name,lines] of Object.entries(files)){
      const body=lines.join('\n');
      fs.writeFileSync(path.join(dir,name),name.endsWith('.zst')?zstdCompressSync(body):body);
    }
    execFileSync(process.execPath,[cli,'--year','2024','--dir',dir,'--out','test.html',...args],
      {cwd:dir,stdio:'pipe'});
    const html=fs.readFileSync(path.join(dir,'test.html'),'utf8');
    assert.doesNotMatch(html,/private-sentinel|secret-directory|<script>bad/);
    const d=JSON.parse(html.match(/^const d=(.+)$/m)[1]);
    assert.equal(Object.values(d.projects).reduce((sum,n)=>sum+n,0)+d.projectSummary.unassigned,d.num);
    return d;
  };
}
test('Zstandard, duplicate turns, leap day, privacy, usage and malformed input',t=>{
  const run=fixture(t);
  const m=event({type:'item_completed',turn_id:'x',item:{type:'UserMessage',content:[{text:'为什么为什么 private-sentinel'}]}});
  const d=run({'a.jsonl.zst':[
    event({id:'s',cwd:'/secret-directory'},'session_meta'),
    event({turn_id:'x',model:'model-a'},'turn_context'),m,m,'{',
    event({type:'token_count',info:{total_token_usage:{input_tokens:120,cached_input_tokens:80,output_tokens:5}}})
  ]},['--anonymous-projects','--name','</script><script>bad']);
  assert.equal(d.num,1);
  assert.equal(d.days['02-29'],1);
  assert.equal(d.words['为什么'],1);
  assert.equal(d.errors,1);
  assert.deepEqual(d.tokens,[120,80,5]);
  assert.equal(d.models['model-a'],1);
});
test('legacy messages, subagents, year filter and no overwriting',t=>{
  const run=fixture(t),msg=event({type:'user_message',message:'继续'});
  const d=run({'a.jsonl':[msg,event({type:'user_message'},'event_msg','2023-03-01T12:00:00')],
    'b.jsonl':[event({source:{subagent:{}}},'session_meta'),msg]});
  assert.equal(d.again,1);
  assert.equal(d.num,1);
  assert.throws(()=>run({}),/EEXIST/);
});
test('demo runs without sessions',t=>{
  const d=fixture(t)({},['--demo']);
  assert.equal(d.demo,true);
  assert.equal(d.num,900);
});

test('embedded Unicode separators do not split JSONL records',t=>{
  const d=fixture(t)({'unicode.jsonl.zst':[
    event({type:'user_message',message:'测试\u2028为什么\u2029private-sentinel'})
  ]});
  assert.equal(d.num,1);
  assert.equal(d.errors,0);
  assert.equal(d.words['为什么'],1);
});
test('year-end snapshot accounts for corrections and cross-year history',t=>{
  const usage=(n,date)=>event({type:'token_count',info:{total_token_usage:{
    input_tokens:n,cached_input_tokens:n/2,output_tokens:n/10
  }}},'event_msg',date);
  const d=fixture(t)({'counter.jsonl':[
    usage(100,'2023-12-30T12:00:00'),event({type:'user_message',message:'测试'}),
    usage(400),usage(240),usage(300),usage(900,'2025-03-01T12:00:00')
  ]});
  assert.deepEqual(d.tokens,[200,100,20]);
});

test('a client upgrade keeps old turns and deduplicates mirrored messages',t=>{
  const old=id=>event({type:'user_message',turn_id:id,message:'修复'});
  const recent=id=>event({type:'item_completed',turn_id:id,
    item:{type:'UserMessage',content:[{text:'测试'}]}});
  const d=fixture(t)({
    'a.jsonl':[old('a'),old('b')],
    'b.jsonl.zst':[recent('c'),recent('d')],
    'c.jsonl':[old('e'),old('f'),recent('f')]
  });
  assert.equal(d.errors,0);
  assert.equal(d.num,6);
  assert.equal(d.words['测试'],3);
  assert.equal(d.words['修复'],3);
});

function renderPages(d){
  const template=fs.readFileSync(new URL('template.html',import.meta.url),'utf8');
  const script=template.replace('__REPORT_DATA__',()=>JSON.stringify(d)).match(/<script>([\s\S]*)<\/script>/)[1];
  const deck={innerHTML:''};
  vm.runInNewContext(script.slice(0,script.indexOf('deck.querySelectorAll')),
    {deck,document:{querySelector:()=>({})},info:{insertAdjacentHTML(){}}},{timeout:1000});
  return deck.innerHTML;
}

// Repository fixtures are synthetic; tests never consult private session logs.
import {createProjectResolver} from './projects.mjs';
const tempProject=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yearbook-project-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
};
const makeRepo=(root,remote)=>{
  fs.mkdirSync(path.join(root,'.git'),{recursive:true});
  fs.writeFileSync(path.join(root,'.git','config'),remote?'[remote "origin"]\n  url = '+remote+'\n':'');
};

test('repository identities unify SSH/HTTPS and ignore credentials without merging owners',()=>{
  const resolve=createProjectResolver();
  const a=resolve({cwd:'/unavailable/a',git:{repository_url:'https://user:private-sentinel@github.com/Team/Atlas.git?token=private-sentinel'}});
  const b=resolve({git:{repository_url:'git@github.com:team/atlas.git'}});
  const c=resolve({git:{repository_url:'https://github.com/other/atlas.git'}});
  assert.equal(a.key,b.key);
  assert.notEqual(b.key,c.key);
  assert.equal(a.name,'Atlas');
  assert.doesNotMatch(JSON.stringify(a),/private-sentinel|user:/);
});

test('local repository subdirectories resolve to their origin project',t=>{
  const root=path.join(tempProject(t),'checkout-with-a-different-name');
  makeRepo(root,'https://example.invalid/team/actual-project.git');
  const sub=path.join(root,'src','components');fs.mkdirSync(sub,{recursive:true});
  const resolve=createProjectResolver();
  assert.deepEqual(resolve({cwd:sub}),resolve({cwd:root}));
  assert.equal(resolve({cwd:sub}).name,'actual-project');
  assert.equal(resolve({cwd:sub}).kind,'repository');
});

test('linked worktrees use the common repository, including repositories without origins',t=>{
  const root=tempProject(t),main=path.join(root,'main'),worktree=path.join(root,'worktree');
  makeRepo(main);
  const gitDir=path.join(main,'.git','worktrees','branch');fs.mkdirSync(gitDir,{recursive:true});
  fs.writeFileSync(path.join(gitDir,'commondir'),'../..\n');
  fs.mkdirSync(worktree);fs.writeFileSync(path.join(worktree,'.git'),'gitdir: '+gitDir+'\n');
  const resolve=createProjectResolver();
  assert.deepEqual(resolve({cwd:worktree}),resolve({cwd:main}));
  assert.equal(resolve({cwd:worktree}).name,'main');
});

test('generated chat folders are unassigned, while a nested real repository is recognized',t=>{
  const chat=path.join(tempProject(t),'Codex','2024-02-29','work');
  fs.mkdirSync(chat,{recursive:true});
  const container=path.dirname(path.dirname(chat));
  makeRepo(container,'https://example.invalid/team/chat-container.git');
  const checkout=path.join(chat,'work','actual');makeRepo(checkout,'git@example.invalid:team/actual.git');
  const resolve=createProjectResolver();
  assert.equal(resolve({cwd:container}).name,'chat-container');
  assert.equal(resolve({cwd:chat}),null);
  assert.equal(resolve({cwd:'C:\\Users\\Example\\Documents\\Codex\\2024-02-29\\zhe'}),null);
  assert.equal(resolve({cwd:checkout}).name,'actual');
  assert.equal(resolve({cwd:''}),null);
});

test('non-repository directories retain distinct identities and normalize Windows path casing',()=>{
  const resolve=createProjectResolver();
  const a=resolve({cwd:'Z:\\yearbook-fixture\\alpha\\same'});
  const b=resolve({cwd:'z:/yearbook-fixture/alpha/same/'});
  const c=resolve({cwd:'Z:\\yearbook-fixture\\beta\\same'});
  assert.equal(a.kind,'directory');assert.equal(a.key,b.key);assert.notEqual(a.key,c.key);
});

test('project names are shown by default without merging same-name repositories',t=>{
  const message=id=>event({type:'user_message',turn_id:id,message:'测试'});
  const meta=(id,owner)=>event({id,cwd:'/secret-directory/'+owner,git:{repository_url:'https://user:private-sentinel@example.invalid/'+owner+'/same.git'}},'session_meta');
  const d=fixture(t)({
    'a.jsonl':[meta('a','alpha'),message('a')],
    'b.jsonl':[meta('b','beta'),message('b')],
    'c.jsonl':[meta('c','alpha'),message('c')]
  });
  assert.deepEqual(d.projects,{same:2,'same（2）':1});
  assert.match(renderPages(d),/same（2）/);
  assert.deepEqual(d.projectSummary,{repositories:2,directories:0,unassigned:0});
  assert.doesNotMatch(JSON.stringify(d),/example\.invalid|alpha|beta/);
});

test('anonymous reports hide repository names and group clones by repository',t=>{
  const meta=id=>event({id,cwd:'/secret-directory/'+id,git:{repository_url:'https://example.invalid/team/hidden-name.git'}},'session_meta');
  const d=fixture(t)({
    'a.jsonl':[meta('a'),event({type:'user_message',message:'继续'})],
    'b.jsonl':[meta('b'),event({type:'user_message',message:'继续'})]
  },['--anonymous-projects']);
  assert.deepEqual(d.projects,{'项目 01':2});
  assert.doesNotMatch(JSON.stringify(d),/hidden-name|secret-directory|example\.invalid/);
});

test('turn-level working directories override the initial session directory',t=>{
  const root=tempProject(t),a=path.join(root,'a'),b=path.join(root,'b');
  makeRepo(a,'https://example.invalid/team/first.git');makeRepo(b,'https://example.invalid/team/second.git');
  const d=fixture(t)({'turns.jsonl':[
    event({id:'session',cwd:a,git:{repository_url:'https://example.invalid/team/first.git'}},'session_meta'),
    // The message can be logged before its context is emitted.
    event({type:'user_message',turn_id:'first',message:'测试'}),
    event({turn_id:'first',cwd:a,model:'model-a'},'turn_context'),
    event({turn_id:'second',cwd:b,model:'model-a'},'turn_context'),
    event({type:'user_message',turn_id:'second',message:'测试'})
  ]},['--show-projects']);
  assert.deepEqual(d.projects,{first:1,second:1});
  assert.equal(d.projectSummary.repositories,2);
});

test('a year containing only unassigned chats still produces a report with all messages',t=>{
  const d=fixture(t)({'chat.jsonl':[
    event({id:'chat',cwd:'C:\\Users\\Example\\Documents\\Codex\\2024-02-29\\work'},'session_meta'),
    event({type:'user_message',message:'继续'})
  ]},['--show-projects']);
  assert.equal(d.num,1);assert.deepEqual(d.projects,{});
  assert.deepEqual(d.projectSummary,{repositories:0,directories:0,unassigned:1});
  assert.match(renderPages(d),/这些会话尚未关联项目/);
  assert.match(renderPages(d),/另有 1 条消息未关联项目/);
});


test('legacy show-projects is accepted and explicit anonymization takes precedence',t=>{
  for(const args of [['--show-projects'],['--show-projects','--anonymous-projects']]){
    const d=fixture(t)({'session.jsonl':[
      event({id:'s',cwd:'/secret-directory',git:{repository_url:'https://example.invalid/team/public-name.git'}},'session_meta'),
      event({type:'user_message',message:'测试'})
    ]},args);
    assert.deepEqual(d.projects,{[args.includes('--anonymous-projects')?'项目 01':'public-name']:1});
  }
});
