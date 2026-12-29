import test from 'node:test';
import {renderReport} from './report.mjs';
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
    assert.doesNotMatch(html,/__REPORT_(?:DATA|PAGES|INFO|TITLE|HEADER)__/);
    assert.equal((html.match(/<section class=/g)||[]).length,9);
    assert.match(html,/<div id=deck><section class=/);
    const d=JSON.parse(html.match(/^const d=(.+)$/m)[1]);
    assert.equal(Object.values(d.projects).reduce((sum,n)=>sum+n,0)+d.projectSummary.conversations+d.projectSummary.unassigned,d.num);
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

const renderPages=d=>renderReport(d).pages;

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
  assert.deepEqual(d.projectSummary,{repositories:2,appProjects:0,directories:0,conversations:0,unassigned:0});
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
  assert.deepEqual(d.projectSummary,{repositories:0,appProjects:0,directories:0,conversations:1,unassigned:0});
  assert.match(renderPages(d),/这些记录主要是普通会话/);
  assert.match(renderPages(d),/普通会话 1 条消息/);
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

import {loadProjectIndex} from './project-index.mjs';
async function desktopFixture(t){
  const home=tempProject(t),{DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(home,'state_5.sqlite'));
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,metadata TEXT,updated_at_ms INTEGER);
    CREATE TABLE project_roots(project_id TEXT,position INTEGER,path TEXT);
    CREATE TABLE threads(id TEXT,cwd TEXT,project_id TEXT,git_origin_url TEXT);`);
  return {home,db,DatabaseSync};
}

test('desktop project names resolve internal ChatGPT IDs and migrated duplicate records',async t=>{
  const {home,db}=await desktopFixture(t);
  const cwd=path.join(home,'.chatgpt-projects','g-p-test-internal');
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('new','Physics Lab',JSON.stringify({
    'codex.chatGptBacking':JSON.stringify({projectId:'g-p-test-internal',accountId:'private-sentinel'}),
    'codex.localProjectId':'legacy'
  }),2);
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('old','Physics Lab','{}',1);
  for(const id of ['new','old'])db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run(id,0,cwd);
  db.close();
  const index=await loadProjectIndex(home),resolve=createProjectResolver({index});
  const project=resolve({cwd:path.join(cwd,'work')});
  assert.equal(project.name,'Physics Lab');assert.equal(project.kind,'application');
  assert.doesNotMatch(JSON.stringify(project),/private-sentinel|accountId/);
  assert.deepEqual(index.warnings,[]);
});

test('current desktop memberships recover project names for generated chat directories',async t=>{
  const {home,db,DatabaseSync}=await desktopFixture(t);
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('native','Learning Project','{}',1);
  db.close();
  fs.writeFileSync(path.join(home,'.codex-global-state.json'),JSON.stringify({
    'local-projects':{'legacy':{id:'legacy',name:'Stale Project',rootPaths:[]}},
    'thread-project-assignments':{assigned:{projectKind:'local',projectId:'legacy'}}
  }));
  const settings=new DatabaseSync(path.join(home,'.codex-global-state.sqlite'));
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)');
  const insert=settings.prepare('INSERT INTO settings VALUES(?,?,?)');
  insert.run('global','app-server-project-id-by-legacy-project-id-by-host',JSON.stringify({local:{legacy:'native'}}));
  insert.run('global','thread-project-assignments',JSON.stringify({assigned:{projectKind:'local',projectId:'native'}}));
  insert.run('global','projectless-thread-ids',JSON.stringify(['ordinary']));
  insert.run('owner','thread-workspace-state-v1:workspace',JSON.stringify({project:{projectKind:'local',projectId:'native'}}));
  settings.close();
  const resolve=createProjectResolver({index:await loadProjectIndex(home)});
  const cwd='C:\\Users\\Example\\Documents\\Codex\\2024-02-29\\work';
  assert.equal(resolve({session:'assigned',cwd}).name,'Learning Project');
  assert.equal(resolve({session:'workspace',cwd}).name,'Learning Project');
  assert.equal(resolve({session:'ordinary',cwd}),null);
  assert.equal(resolve.isOrdinary({session:'ordinary',cwd}),true);
});

test('desktop database can supply absent logged cwd and git metadata without reading chat content',async t=>{
  const {home,db}=await desktopFixture(t);
  db.prepare('INSERT INTO threads VALUES(?,?,?,?)').run('s','Z:\\offline\\repo',null,'https://example.invalid/team/recovered.git');
  db.close();
  const resolve=createProjectResolver({index:await loadProjectIndex(home)});
  assert.equal(resolve({session:'s'}).name,'recovered');
  assert.notEqual(resolve({session:'s',cwd:'Z:\\unrelated\\directory'}).name,'recovered');
});

test('missing or broken desktop databases preserve log-only behavior',async t=>{
  const home=tempProject(t);
  fs.writeFileSync(path.join(home,'state_5.sqlite'),'not a database');
  const index=await loadProjectIndex(home);
  assert.equal(index.warnings.length,1);
  const resolve=createProjectResolver({index});
  assert.equal(resolve({git:{repository_url:'https://example.invalid/team/available.git'}}).name,'available');
  assert.equal(resolve({cwd:path.join(home,'.chatgpt-projects','g-p-no-name')}),null);
});

test('desktop root matching respects session boundaries and ambiguous shared roots',async t=>{
  const {home,db}=await desktopFixture(t),container=path.join(home,'Codex');
  const shared=path.join(home,'shared');
  for(const [id,title,root]of [['a','Container',container],['b','One',shared],['c','Two',shared]]){
    db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run(id,title,'{}',1);
    db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run(id,0,root);
  }
  db.close();
  const index=await loadProjectIndex(home);
  assert.equal(index.resolve({cwd:path.join(container,'2024-02-29','work')}),null);
  assert.equal(index.resolve({cwd:shared}),null);
});

test('conflicting account-scoped settings are not arbitrarily merged',async t=>{
  const {home,db,DatabaseSync}=await desktopFixture(t);db.close();
  const settings=new DatabaseSync(path.join(home,'.codex-global-state.sqlite'));
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)');
  for(const [scope,title]of [['first','One'],['second','Two']])settings.prepare('INSERT INTO settings VALUES(?,?,?)').run(scope,'local-projects',JSON.stringify({p:{id:'p',name:title,rootPaths:['Z:\\test-project']}}));
  settings.close();
  const index=await loadProjectIndex(home);
  assert.equal(index.resolve({cwd:'Z:\\test-project'}),null);
});

// Public regression fixtures use only invented projects and session records.
test('app project titles also group other checkouts of the same repository',async t=>{
  const {home,db}=await desktopFixture(t),checkout=path.join(home,'renamed-checkout');
  makeRepo(checkout,'https://example.invalid/team/underlying-repo.git');
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('p','Friendly Project','{}',1);
  db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('p',0,checkout);db.close();
  const resolve=createProjectResolver({index:await loadProjectIndex(home)});
  const project=resolve({cwd:checkout});
  assert.deepEqual(resolve({cwd:'Z:\\another-copy',git:{repository_url:'git@example.invalid:team/underlying-repo.git'}}),project);
  assert.equal(project.name,'Friendly Project');
});

test('a missing explicitly assigned project is distinguished from an ordinary conversation',async t=>{
  const home=tempProject(t);
  fs.writeFileSync(path.join(home,'.codex-global-state.json'),JSON.stringify({
    'thread-project-assignments':{s:{projectKind:'local',projectId:'deleted'}}
  }));
  const resolve=createProjectResolver({index:await loadProjectIndex(home)});
  const hint={session:'s',cwd:'C:\\Users\\Example\\Documents\\Codex\\2024-02-29\\work'};
  assert.equal(resolve(hint),null);assert.equal(resolve.isOrdinary(hint),false);
});

test('CLI uses local desktop names, separates ordinary chats and anonymizes names on request',async t=>{
  const {home,db}=await desktopFixture(t),sessions=path.join(home,'sessions');fs.mkdirSync(sessions);
  db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run('p','Friendly Project','{}',1);db.close();
  fs.writeFileSync(path.join(home,'.codex-global-state.json'),JSON.stringify({
    'thread-project-assignments':{assigned:{projectKind:'local',projectId:'p'}},
    'projectless-thread-ids':['ordinary']
  }));
  for(const id of ['assigned','ordinary'])fs.writeFileSync(path.join(sessions,id+'.jsonl'),[
    event({id,cwd:'C:\\Users\\Example\\Documents\\Codex\\2024-02-29\\work'},'session_meta'),
    event({type:'user_message',message:'测试 private-sentinel'})
  ].join('\n'));
  for(const anonymous of [false,true]){
    const out=path.join(home,anonymous?'anonymous.html':'named.html');
    execFileSync(process.execPath,[cli,'--year','2024','--dir',sessions,'--out',out,...(anonymous?['--anonymous-projects']:[])],{stdio:'pipe'});
    const html=fs.readFileSync(out,'utf8'),d=JSON.parse(html.match(/^const d=(.+)$/m)[1]);
    assert.deepEqual(d.projects,{[anonymous?'项目 01':'Friendly Project']:1});
    assert.deepEqual(d.projectSummary,{repositories:0,appProjects:1,directories:0,conversations:1,unassigned:0});
    assert.equal(d.num,2);assert.doesNotMatch(html,/private-sentinel|C:\\\\Users/);
    if(anonymous)assert.doesNotMatch(html,/Friendly Project/);
    assert.match(renderPages(d),/普通会话 1 条消息/);
  }
});

test('static rendering includes all pages and escapes project names without browser scripts',()=>{
 const d={year:2026,name:'<MY>',demo:true,files:1,errors:0,num:1,sessions:1,days:{'01-01':1},hours:{12:1},months:{1:1},words:{},again:0,models:{'<model>':1},projects:{'<project>':1},tokens:[100,20,5],measured:1};
 const {pages,info,title}=renderReport(d);
 assert.equal((pages.match(/<section class=/g)||[]).length,9);
 assert.doesNotMatch(pages,/<section hidden|<MY>|<model>|<project>/);
 assert.match(pages,/&lt;project&gt;/);
 assert.match(pages,/id="titleCard" role="status"><strong>/);
 assert.match(pages,/class="wish" aria-hidden="false"/);
 assert.match(info,/统计/);
 assert.equal(title,'2026 Codex 年度报告');
});
