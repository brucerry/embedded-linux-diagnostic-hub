'use strict';
const a=require('node:assert/strict');
function action(mode,ordinal){
    a.ok(['rebuild','reuse'].includes(mode));a.ok(Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=3);
    return mode==='reuse'&&ordinal>1?'reuse':'configure';
}
async function runConfigured(page,expect,mark=()=>{}){
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    const navigation=flow.getByRole('navigation',{name:'Automation setup steps'});
    const review=navigation.getByRole('button',{name:/Review/});
    await expect(review).toHaveAttribute('aria-current','step',{timeout:10000});
    const run=flow.getByRole('button',{name:'Run once',exact:true});
    await expect(run).toBeEnabled({timeout:10000});
    await run.click({timeout:10000});mark('new-run-clicked');
}
function assertCommand(record,command){
    a.equal(record.header.transport,'ssh');
    a.equal(record.header.command,command);
    a.equal(record.header.requestBase64,Buffer.from(command).toString('base64'));
    a.deepEqual(record.header.execution,{mode:'independent-script',intent:'script',timeoutMs:60000});
}
module.exports={action,runConfigured,assertCommand};
