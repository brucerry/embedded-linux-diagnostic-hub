'use strict';
const {first,second}=require('./console-cancel-peer.cjs');
const {delayMs}=require('./console-cancel-cutoff.cjs');
async function prepare(page,expect,peer) {
    await page.getByRole('button',{name:'Connect device',exact:true}).first().click();
    const modal=page.getByRole('dialog',{name:'Connect a Linux device'});
    await modal.getByLabel('Hostname or IP address').fill('127.0.0.1');
    await modal.getByLabel('Port',{exact:true}).fill(String(peer.port));
    await modal.getByLabel('SSH username').fill(peer.account);
    await modal.getByLabel('Password',{exact:true}).fill(peer.password);
    await modal.getByRole('button',{name:'Read fingerprint',exact:true}).click();
    await expect(modal.locator('.fingerprint-panel code')).toHaveText(peer.fingerprint,{timeout:8000});
    await modal.getByLabel('I verified this fingerprint with a trusted source.').check();
    await modal.getByRole('button',{name:'Connect via SSH',exact:true}).click();
    await expect(modal).not.toBeVisible({timeout:20000});
    await expect.poll(()=>peer.readyForArm,{timeout:8000}).toBe(true);
    await page.getByRole('button',{name:'Automation',exact:true}).click();
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    const stage=label=>flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:new RegExp('^\\s*[1-9]\\s*'+label+'$')}).click();
    await stage('Connection');
    await flow.getByLabel('SSH execution mode',{exact:true}).selectOption('console');
    await flow.getByLabel('SSH shell prompt alternatives',{exact:true}).fill('hub-fixture:/# ');
    await stage('Commands');
    await flow.getByLabel('Step 1 name (optional)',{exact:true}).fill('Hosted first probe');
    await flow.getByLabel('Command 1 script',{exact:true}).fill(first);
    await flow.getByRole('button',{name:'Add command',exact:true}).click();
    await flow.getByLabel('Step 2 name (optional)',{exact:true}).fill('Hosted second probe');
    await flow.getByLabel('Command 2 script',{exact:true}).fill(second);
    await stage('Timing');
    await flow.getByLabel('Command 2 delay',{exact:true}).fill(String(delayMs/1000));
    await stage('Review');
    await expect(flow.getByRole('button',{name:'Run once',exact:true})).toBeEnabled();
    return flow;
}
module.exports={prepare};
