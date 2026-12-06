'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {action,runConfigured,assertCommand}=require('./reuse-setup.cjs');
t('one setup on reuse arm, three setups on rebuilt arm',()=>{
 a.deepEqual([1,2,3].map(i=>action('reuse',i)),['configure','reuse','reuse']);
 a.deepEqual([1,2,3].map(i=>action('rebuild',i)),['configure','configure','configure']);
 a.throws(()=>action('reuse',4));a.throws(()=>action('fallback',2));
});
t('reused path checks Review and touches only Run once',async()=>{
 const events=[], review={stage:'review'}, button={stage:'run',click:async()=>events.push('run')};
 const navigation={getByRole:(r,{name})=>{a.equal(r,'button');a.ok(name.test('4 Review & Run'));return review}};
 const page={getByRole:(r,{name})=>{a.equal(r,'region');a.equal(name,'Automation');return {getByRole:(r,{name})=>r==='navigation'?navigation:(a.equal(name,'Run once'),button)}}};
 await runConfigured(page,x=>({
  toHaveAttribute:async(k,v)=>{a.equal(x,review);a.equal(k,'aria-current');a.equal(v,'step');events.push('review')},
  toBeEnabled:async()=>{a.equal(x,button);events.push('enabled')}
 }),x=>events.push(x));
 a.deepEqual(events,['review','enabled','run','new-run-clicked']);
 await a.rejects(runConfigured(page,()=>({toHaveAttribute:async()=>{throw Error('wrong stage')}})),/wrong stage/);
 a.equal(events.filter(x=>x==='run').length,1);
});
t('exact journal pin checks command, encoded bytes and execution timeout',()=>{
 const command='hub-fixture-rearm-new';
 const header={transport:'ssh',command,requestBase64:Buffer.from(command).toString('base64'),execution:{mode:'independent-script',intent:'script',timeoutMs:60000}};
 assertCommand({header},command);
 a.throws(()=>assertCommand({header:{...header,requestBase64:'stale'}},command));
 a.throws(()=>assertCommand({header:{...header,execution:{...header.execution,timeoutMs:1}}},command));
});
