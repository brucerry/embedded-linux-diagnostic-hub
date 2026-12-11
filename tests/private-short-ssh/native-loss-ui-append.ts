import { readMainPrefixCounts, runNativePrefixLoss } from './native-loss-runner.mjs';

export async function exercisePrivateNativeSavedPrefix(page: Page, application: any, gateway: ProductGateway) {
    const command = 'hub-fixture-saved-prefix-loss', rearmCommand = command + '-rearm';
    assert.equal(gateway.descriptor.options.host,'127.0.0.1');
    const blank = await readMainPrefixCounts(application);
    assert.deepEqual(blank,{acknowledgments:0,stdout:0,stderr:0,invalid:false,done:false,prefixAcknowledged:false});
    const connected = await connectProductNativeSsh(page,gateway);
    const beforeCaptureIds = new Set((await catalog(page)).map(row=>row.id));
    await targetUntil(gateway,targetProgramsIdle);
    const armed = await gateway.control({action:'program',program:{command,stdoutBytes:64,stderrBytes:32}});
    const after = armed.events.at(-1)?.sequence ?? 0;
    await prepare(page,command);
    await run(page);
    const active = await targetUntil(gateway,value=>value.owners.outputGates===1 &&
        value.events.some(event=>event.sequence>after&&event.type==='exec-command'&&event.command===command));
    const channel=active.events.find(event=>event.sequence>after&&event.type==='exec-command'&&event.command===command)?.channel;
    assert.ok(channel);
    assert.equal((await runner(page)).busy,true);
    return await runNativePrefixLoss({
        application, context:{command,channel,after}, beforeCaptureIds,
        target:{host:'127.0.0.1',snapshot:()=>gateway.control({action:'snapshot'}),
            dropOwnedClient:()=>gateway.control({action:'disconnect-clients'})},
        readNewCapture:async()=>{
            await idle(page);
            const row=await uniqueCapture(page,beforeCaptureIds,command);
            const summary=await read(page,row.id);
            assert.equal(await connection(page),'');
            await targetUntil(gateway,value=>Object.values(value.owners).every(count=>count===0));
            return {row,read:summary};
        },
        awaitExplicitRearm:async()=>{
            const rearmed=await connectProductNativeSsh(page,gateway,connected.trust);
            const before = new Set((await catalog(page)).map(row=>row.id));
            await gateway.control({action:'program',program:{command:rearmCommand,stdoutBytes:64,stderrBytes:32}});
            await prepare(page,rearmCommand);
            await run(page);
            await expect(flow(page).locator('.automation-state')).toContainText('Flow finished',{timeout:15000});
            await idle(page);
            const row=await uniqueCapture(page,before,rearmCommand);
            assertProductSshRead(row,await read(page,row.id),{stdout:64,stderr:32});
            const end=await gateway.control({action:'snapshot'});
            return {explicit:true,unchangedGeneration:connected.generation===rearmed.generation,
                originalExecutions:end.events.filter(event=>event.sequence>after&&event.type==='exec-command'&&event.command===command).length};
        },
    });
}
