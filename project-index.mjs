import fs from 'node:fs';
import path from 'node:path';

const parse=value=>{try{return JSON.parse(value)}catch{return null}};
const read=file=>{try{return fs.readFileSync(file,'utf8')}catch{return ''}};
const win=p=>/^(?:[a-z]:[\\/]|\\\\)/i.test(p);
const pathKey=p=>{
  if(typeof p!=='string'||!p)return '';
  const normalized=(win(p)?path.win32:path.posix).normalize(p).replace(/\\/g,'/').replace(/\/$/,'');
  return win(p)?normalized.toLowerCase():normalized;
};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const name=value=>typeof value==='string'?value.trim():'';
const inside=(cwd,root)=>cwd===root||cwd.startsWith(root+'/');

// All sources are optional, read-only desktop data. Never read credentials or prompt text.
export async function loadProjectIndex(home){
  const aliases=new Map(),roots=new Map(),memberships=new Map(),threads=new Map(),ordinary=new Set();
  const warnings=[];
  function addProject(id,title,paths=[],extraAliases=[]){
    title=name(title);if(!id||!title)return;
    const keys=paths.filter(p=>typeof p==='string'&&p).map(pathKey);
    let project=aliases.get(id);
    if(!project)for(const root of keys){
      project=roots.get(root)?.find(p=>p.name===title);
      if(project)break;
    }
    project??={key:'app:'+id,name:title,kind:'application'};
    aliases.set(id,project);
    for(const alias of extraAliases)if(alias)aliases.set(alias,project);
    for(const root of keys){
      if(!roots.has(root))roots.set(root,[]);
      if(!roots.get(root).includes(project))roots.get(root).push(project);
    }
    return project;
  }
  const state=home?object(parse(read(path.join(home,'.codex-global-state.json')))):{};
  const workspaces=new Map();
  for(const [key,value] of Object.entries(state))if(key.startsWith('electron-owner-atoms:')){
    for(const [atom,v] of Object.entries(object(value)))if(atom.startsWith('thread-workspace-state-v1:')){
      workspaces.set(atom.slice('thread-workspace-state-v1:'.length),v);
    }
  }
  let DatabaseSync;
  async function open(file){
    if(!home||!fs.existsSync(path.join(home,file)))return null;
    try{
      DatabaseSync??=(await import('node:sqlite')).DatabaseSync;
      return new DatabaseSync(path.join(home,file),{readOnly:true});
    }catch{warnings.push(file);return null}
  }
  const settings=await open('.codex-global-state.sqlite');
  if(settings)try{
    const rows=settings.prepare("SELECT key,value FROM settings WHERE key IN ('local-projects','thread-project-assignments','projectless-thread-ids','app-server-project-id-by-legacy-project-id-by-host') OR key LIKE 'thread-workspace-state-v1:%'").all();
    const values=new Map();
    for(const {key,value}of rows){if(!values.has(key))values.set(key,new Set());values.get(key).add(value)}
    // Conflicting account scopes must not be combined or chosen arbitrarily.
    for(const [key,options]of values){
      if(options.size!==1)continue;
      const value=parse([...options][0]);if(value===null)continue;
      if(key.startsWith('thread-workspace-state-v1:'))workspaces.set(key.slice('thread-workspace-state-v1:'.length),value);
      else state[key]=value;
    }
  }catch{warnings.push('.codex-global-state.sqlite')}finally{settings.close()}
  const db=await open('state_5.sqlite');
  if(db)try{
    const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
    const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name));
    if(tables.has('projects')&&tables.has('project_roots')){
      const paths=new Map();
      for(const row of db.prepare('SELECT project_id,path FROM project_roots ORDER BY position').all()){
        if(!paths.has(row.project_id))paths.set(row.project_id,[]);
        paths.get(row.project_id).push(row.path);
      }
      const projectColumns=columns('projects');
      const metadata=projectColumns.has('metadata')?'metadata':"'{}' AS metadata";
      const order=projectColumns.has('updated_at_ms')?' ORDER BY updated_at_ms DESC':'';
      for(const row of db.prepare('SELECT id,name,'+metadata+' FROM projects'+order).all()){
        const meta=object(parse(row.metadata)),backing=object(typeof meta['codex.chatGptBacking']==='string'?parse(meta['codex.chatGptBacking']):meta['codex.chatGptBacking']);
        addProject('local:'+row.id,row.name,paths.get(row.id)||[],[
          meta['codex.localProjectId']?'local:'+meta['codex.localProjectId']:null,
          backing.projectId?'chatgpt:'+backing.projectId:null
        ]);
      }
    }
    if(tables.has('threads')){
      const available=columns('threads');
      const selected=['id','cwd','project_id','git_origin_url'].filter(k=>available.has(k));
      if(selected.includes('id'))for(const row of db.prepare('SELECT '+selected.join(',')+' FROM threads').all()){
        threads.set(row.id,row);
        if(row.project_id)memberships.set(row.id,{projectKind:'local',projectId:row.project_id});
      }
    }
  }catch{warnings.push('state_5.sqlite')}finally{db.close()}
  for(const mapping of Object.values(object(state['app-server-project-id-by-legacy-project-id-by-host']))){
    for(const [legacy,current] of Object.entries(object(mapping))){
      const project=aliases.get('local:'+current);
      if(project)aliases.set('local:'+legacy,project);
    }
  }
  for(const [id,p]of Object.entries(state['local-projects']&&typeof state['local-projects']==='object'?state['local-projects']:{})){
    if(p&&typeof p==='object')addProject('local:'+(p.id||id),p.name,Array.isArray(p.rootPaths)?p.rootPaths:[]);
  }
  for(const [id,assignment]of Object.entries(object(state['thread-project-assignments'])))memberships.set(id,assignment);
  for(const id of Array.isArray(state['projectless-thread-ids'])?state['projectless-thread-ids']:[]){
    ordinary.add(id);memberships.delete(id);
  }
  for(const [id,value]of workspaces){
    if(value?.project?.projectId){memberships.set(id,value.project);ordinary.delete(id)}
    else if(value&&Object.hasOwn(value,'project')&&value.project===null){ordinary.add(id);memberships.delete(id)}
  }
  return {
    warnings,
    isOrdinary:session=>ordinary.has(session),
    hasMembership:session=>memberships.has(session),
    knownRoots:()=>[...roots].filter(([,projects])=>projects.length===1).map(([cwd,projects])=>({cwd,project:projects[0]})),
    complete(context){
      const row=threads.get(context.session);if(!row)return context;
      const cwd=context.cwd||row.cwd||'';
      const same=!row.cwd||pathKey(cwd)===pathKey(row.cwd);
      return {...context,cwd,git:context.git?.repository_url||!same?context.git:{...context.git,repository_url:row.git_origin_url}};
    },
    resolve({session,cwd}){
      const assignment=memberships.get(session);
      if(assignment){
        const project=aliases.get(assignment.projectKind+':'+assignment.projectId);
        if(project)return project;
      }
      const key=pathKey(cwd);if(!key)return null;
      const boundary=key.match(/^(.*(?:^|\/)codex\/\d{4}-\d{2}-\d{2})(?:\/([^/]+))?/i);
      const limit=boundary?boundary[1]+(boundary[2]?'/'+boundary[2]:''):null;
      const matches=[...roots.keys()].filter(root=>inside(key,root)&&(!limit||inside(root,limit))).sort((a,b)=>b.length-a.length);
      if(matches.length){
        const projects=roots.get(matches[0]);if(projects.length===1)return projects[0];
      }
      const chatgpt=key.match(/(?:^|\/)\.chatgpt-projects\/([^/]+)(?:\/|$)/);
      return chatgpt?aliases.get('chatgpt:'+chatgpt[1])||null:null;
    }
  };
}
