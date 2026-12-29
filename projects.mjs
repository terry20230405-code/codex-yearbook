import fs from 'node:fs';
import path from 'node:path';

// Interpret recorded paths with their original platform's rules, even offline.
const windows=p=>/^(?:[a-z]:[\\/]|\\\\)/i.test(p);
const flavor=p=>windows(p)?path.win32:path.posix;
const normalized=p=>{
  const value=flavor(p).normalize(p).replace(/[\\/]+$/,'');
  return windows(p)?value.toLowerCase():value;
};
const read=file=>{try{return fs.readFileSync(file,'utf8')}catch{return ''}};
const isDirectory=file=>{try{return fs.statSync(file).isDirectory()}catch{return false}};
const basename=p=>flavor(p).basename(flavor(p).normalize(p));
const chatBoundary=cwd=>{
  const match=cwd.match(/^(.*(?:^|[\\/])Codex[\\/]\d{4}-\d{2}-\d{2})(?:[\\/]([^\\/]+))?/i);
  return match?normalized(match[1]+(match[2]?'/'+match[2]:'')):null;
};

function repository(remote){
  if(typeof remote!=='string'||!remote.trim())return null;
  let value=remote.trim();
  // Git's scp-style SSH spelling; do not treat Windows drive letters as hosts.
  if(!windows(value)&&!value.includes('://')){
    const scp=value.match(/^(?:[^@/:]+@)?([^/:]+):(.+)$/);
    if(scp)value='ssh://'+scp[1]+'/'+scp[2];
  }
  try{
    const url=new URL(value);
    if(!['https:','http:','ssh:','git:'].includes(url.protocol))return null;
    const repoPath=url.pathname.replace(/^\/+|\/+$/g,'').replace(/\.git$/i,'');
    if(!repoPath)return null;
    const host=url.hostname.toLowerCase();
    const port=url.port&&!(url.protocol==='ssh:'&&url.port==='22')?':'+url.port:'';
    const identity=(host==='github.com'?repoPath.toLowerCase():repoPath);
    let name=repoPath.split('/').at(-1);
    try{name=decodeURIComponent(name)}catch{}
    // Credentials, query strings, local paths and repository URLs stay internal.
    return {key:'remote:'+host+port+'/'+identity,name,kind:'repository'};
  }catch{return null}
}

function origin(config){
  let inOrigin=false;
  for(const line of config.split(/\r?\n/)){
    if(/^\s*\[/.test(line)){
      inOrigin=/^\s*\[remote\s+"origin"\]\s*(?:[#;].*)?$/i.test(line);
    }else if(inOrigin){
      const match=line.match(/^\s*url\s*=\s*(.*?)\s*$/i);
      if(match)return match[1].replace(/^"(.*)"$/,'$1');
    }
  }
  return '';
}

export function createProjectResolver({index}={}){
  const roots=new Map(),cache=new Map();
  function localRepository(cwd){
    // A foreign or relative logged path must never be resolved under this process's cwd.
    if(!path.isAbsolute(cwd)||(windows(cwd)&&process.platform!=='win32'))return null;
    let dir=path.normalize(cwd);const visited=[],boundary=chatBoundary(cwd);
    while(true){
      const key=normalized(dir);
      if(roots.has(key)){
        const found=roots.get(key);for(const v of visited)roots.set(v,found);return found;
      }
      visited.push(key);
      const marker=path.join(dir,'.git');
      let gitDir=isDirectory(marker)?marker:null;
      if(!gitDir){
        const match=read(marker).match(/^gitdir:\s*(.+?)\s*$/m);
        if(match)gitDir=path.resolve(dir,match[1]);
      }
      if(gitDir){
        const common=read(path.join(gitDir,'commondir')).trim();
        const commonDir=common?path.resolve(gitDir,common):gitDir;
        const remote=repository(origin(read(path.join(commonDir,'config'))));
        const result=remote||{key:'local:'+normalized(commonDir),name:basename(commonDir)==='.git'?basename(path.dirname(commonDir)):basename(dir),kind:'repository'};
        for(const v of visited)roots.set(v,result);
        return result;
      }
      if(key===boundary)break;
      const parent=path.dirname(dir);
      if(parent===dir)break;
      dir=parent;
    }
    for(const v of visited)roots.set(v,null);
    return null;
  }
  const applicationsByRepository=new Map();
  for(const {cwd,project}of index?.knownRoots?.()||[]){
    const repository=localRepository(cwd);if(!repository)continue;
    if(!applicationsByRepository.has(repository.key))applicationsByRepository.set(repository.key,new Set());
    applicationsByRepository.get(repository.key).add(project);
  }
  const applicationFor=repository=>{
    const projects=applicationsByRepository.get(repository.key);
    return projects?.size===1?[...projects][0]:repository;
  };
  const resolve=(context={})=>{
    context=index?.complete(context)||context;
    const application=index?.resolve(context);if(application)return application;
    const {cwd='',git}=context;
    const logged=repository(git?.repository_url);
    if(logged)return applicationFor(logged);
    if(typeof cwd!=='string'||!cwd.trim())return null;
    const key=normalized(cwd);
    if(cache.has(key))return cache.get(key);
    let result=localRepository(cwd);
    if(result)result=applicationFor(result);
    if(!result){
      // Projectless desktop chats live here. Slugs such as work/ze are not project names.
      const generated=chatBoundary(cwd)!==null||/(?:^|[\\/])\.chatgpt-projects(?:[\\/]|$)/i.test(cwd);
      const name=basename(cwd);
      result=generated||!name||name==='.'||name==='/'||/^[a-z]:\\?$/i.test(name)?null:
        {key:'directory:'+key,name,kind:'directory'};
    }
    cache.set(key,result);return result;
  };
  resolve.isOrdinary=context=>{
    context=index?.complete(context)||context;
    if(index?.hasMembership(context.session))return false;
    return !!index?.isOrdinary(context.session)||chatBoundary(context.cwd||'')!==null;
  };
  return resolve;
}
