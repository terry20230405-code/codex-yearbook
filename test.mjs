import test from 'node:test';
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
    return JSON.parse(html.match(/^const d=(.+)$/m)[1]);
  };
}
test('Zstandard, duplicate turns, leap day, privacy, usage and malformed input',t=>{
  const run=fixture(t);
  const m=event({type:'item_completed',turn_id:'x',item:{type:'UserMessage',content:[{text:'为什么为什么 private-sentinel'}]}});
  const d=run({'a.jsonl.zst':[
    event({id:'s',cwd:'/secret-directory'},'session_meta'),
    event({turn_id:'x',model:'model-a'},'turn_context'),m,m,'{',
    event({type:'token_count',info:{total_token_usage:{input_tokens:120,cached_input_tokens:80,output_tokens:5}}})
  ]},['--name','</script><script>bad']);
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
