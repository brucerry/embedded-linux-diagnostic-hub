'use strict';
const a=require('node:assert/strict');
function action(mode,ordinal){
    a.ok(['rebuild','reuse','visit'].includes(mode));a.ok(Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=3);
    if(ordinal===1||mode==='rebuild')return 'configure';
    return mode==='visit'?'navigate':'reuse';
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
async function visitStages(page,expect,mark=()=>{},after=()=>{}){
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    const navigation=flow.getByRole('navigation',{name:'Automation setup steps'});
    for(const name of ['Connection','Commands','Timing','Review']){
        const section=navigation.getByRole('button',{name:new RegExp(name)});
        await expect(section).toBeEnabled({timeout:10000});
        await section.click({timeout:10000});
        await expect(section).toHaveAttribute('aria-current','step',{timeout:10000});
        mark('configured-nav-'+name.toLowerCase());
        await after(name);
    }
}
async function visitConfigured(page,expect,mark=()=>{}){
    await visitStages(page,expect,mark);
    await runConfigured(page,expect,mark);
}
function assertCommand(record,command){
    a.equal(record.header.transport,'ssh');
    a.equal(record.header.command,command);
    a.equal(record.header.requestBase64,Buffer.from(command).toString('base64'));
    a.deepEqual(record.header.execution,{mode:'independent-script',intent:'script',timeoutMs:60000});
}
module.exports={action,runConfigured,visitConfigured,visitStages,assertCommand};
