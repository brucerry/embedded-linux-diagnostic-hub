import {channelOrigin,expectedUiChannels} from './persistent-channel-origin';
import a from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {createProductTarget,type ProductTargetSnapshot} from './tests/fixtures/memory-product-gateway-target';

export const oldCommand='hub-fixture-rearm-old';
export const newCommand='hub-fixture-rearm-new';
const retired=(s:ProductTargetSnapshot)=>Object.values(s.owners).every(n=>n===0);
export async function openOwnedRearmPeer(){
    const target=await createProductTarget({clients:new Set(),channels:new Set(),pumps:new Set()});
    a.equal(target.descriptor.host,'127.0.0.1');
    target.control({action:'program',program:{command:oldCommand,stdoutBytes:16,stall:true}});
    target.control({action:'program',program:{command:newCommand,stdoutBytes:64,stderrBytes:32}});
    const bounded=async (accept:(s:ProductTargetSnapshot)=>boolean)=>{
        const deadline=Date.now()+8000;
        do{
            const s=target.snapshot();a.equal(s.cache.droppedEvents,0);
            if(accept(s))return s;
            await sleep(15);
        }while(Date.now()<deadline);
        throw Error('Owned loopback peer timed out');
    };
    const events=(s:ProductTargetSnapshot, type:string, command:string)=>
        s.events.filter(e=>e.type===type&&e.command===command);
    const controlEvidence=(s:ProductTargetSnapshot,ready:number,closed:boolean)=>{
        a.equal(s.cache.droppedEvents,0);
        a.equal(events(s,'exec-command',oldCommand).length,0);
        a.equal(events(s,'exec-command',newCommand).length,0);
        a.equal(events(s,'program-start',oldCommand).length,0);
        a.equal(events(s,'program-start',newCommand).length,0);
        const readyCount=s.events.filter(e=>e.type==='client-ready').length;
        a.ok(readyCount<=ready,'extra authenticated client');
        return readyCount===ready&&(closed?retired(s):s.owners.clients===1);
    };
    return {
        descriptor:target.descriptor,
        armViewer(){
            a.equal(events(target.snapshot(),'exec-command',newCommand).length,0);
            target.control({action:'program',program:{command:newCommand,stdoutBytes:64,stderrBytes:32,stall:true}});
        },
        async verifyViewerHeld(){
            const s=await bounded(s=>s.owners.outputGates===1&&events(s,'program-start',newCommand).length===1);
            const exec=events(s,'exec-command',newCommand);
            a.equal(exec.length,1);a.equal(s.events.filter(e=>e.type==='client-ready').length,1);
            a.equal(s.owners.clients,1);a.equal(events(s,'exec-command',oldCommand).length,0);
            a.equal(events(s,'program-complete',newCommand).length,0);
            a.equal(events(s,'program-start',newCommand)[0].channel,exec[0].channel);
            a.ok(exec[0].channel);return exec[0].channel;
        },
        async releaseViewer(){
            await this.verifyViewerHeld();
            target.control({action:'release-output'});
        },
        persistentPeerPhase(count:number,finished:boolean){
            const s=target.snapshot(), x=s.owners;
            if(s.cache.droppedEvents!==0)return 'peer-ledger-overflow';
            const ready=s.events.filter(e=>e.type==='client-ready').length;
            const closed=s.events.filter(e=>e.type==='client-close').length;
            if(ready!==1)return 'peer-auth-count';
            if(closed!==(finished?1:0))return 'peer-close-count';
            if(events(s,'exec-command',oldCommand).length!==0)return 'peer-unexpected-command';
            const commands=events(s,'exec-command',newCommand),done=events(s,'program-complete',newCommand);
            if(commands.length!==count||new Set(commands.map(e=>e.channel)).size!==count)return 'peer-exec-count';
            if(done.length!==count||!done.every((e,i)=>e.channel===commands[i].channel&&e.sequence>commands[i].sequence&&e.bytes===96))return 'peer-completion-count';
            if(x.clients!==(finished?0:1))return 'peer-client-owners';
            if(x.channels>0)return channelOrigin(s.events,x.channels,newCommand);
            for(const [value,label] of [[x.pumps,'peer-pump-owners'],
                [x.pendingOpen,'peer-pending-opens'],[x.pendingWriteCallbacks,'peer-pending-writes'],
                [x.delays,'peer-delay-owners'],[x.outputGates,'peer-output-gates']] as const)if(value!==0)return label;
            return 'peer-owners-idle';
        },
        async verifyPersistent(count:number,finished:boolean,uiTerminal=false){
            a.ok(Number.isInteger(count)&&count>=0&&count<=182);
            await bounded(s=>{
                a.equal(s.cache.droppedEvents,0);
                const opened=s.events.filter(e=>e.type==='client-ready');
                const closed=s.events.filter(e=>e.type==='client-close');
                a.equal(opened.length,1);
                a.ok(closed.length<=(finished?1:0));
                a.equal(events(s,'exec-command',oldCommand).length,0);
                const commands=events(s,'exec-command',newCommand),done=events(s,'program-complete',newCommand);
                a.equal(commands.length,count);
                a.equal(new Set(commands.map(e=>e.channel)).size,count);
                a.ok(done.length<=count&&done.every((e,i)=>e.channel===commands[i].channel&&e.sequence>commands[i].sequence&&e.bytes===96));
                if(finished) return closed.length===1&&done.length===count&&retired(s)&&
                    (!uiTerminal||expectedUiChannels(s.events,s.owners.channels,newCommand,true));
                const idle=Object.entries(s.owners).every(([k,n])=>k==='clients'||(k==='channels'&&uiTerminal)||n===0);
                return done.length===count&&s.owners.clients===1&&idle&&
                    (uiTerminal?expectedUiChannels(s.events,s.owners.channels,newCommand,false):s.owners.channels===0);
            });
            return true;
        },
        async verifyLinkOnly(which:string){
            const phases:Record<string,[number,boolean]>={'before':[0,true],'first-ready':[1,false],
                'loss-retired':[1,true],'second-ready':[2,false],'disconnect-retired':[2,true]};
            a.ok(Object.hasOwn(phases,which));
            const [ready,closed]=phases[which];
            await bounded(s=>controlEvidence(s,ready,closed));
            return true;
        },
        async dropLinkOnly(){
            await bounded(s=>controlEvidence(s,1,false));
            target.control({action:'disconnect-clients'});
            await bounded(s=>controlEvidence(s,1,true));
        },
        resetLinkOnly(){
            a.equal(controlEvidence(target.snapshot(),2,true),true);
            target.control({action:'reset-events'});
            a.equal(target.snapshot().cache.droppedEvents,0);
        },
        async dropStalledCommand(){
            const s=await bounded(s=>events(s,'program-start',oldCommand).length===1&&s.owners.outputGates===1);
            a.equal(events(s,'program-complete',oldCommand).length,0);
            a.equal(events(s,'exec-command',newCommand).length,0);
            target.control({action:'disconnect-clients'});
            await bounded(retired);
        },
        failurePhase(){
            const snapshot=target.snapshot();
            if(snapshot.cache.droppedEvents!==0)return 'peer-unverified';
            const exec=events(snapshot,'exec-command',newCommand), done=events(snapshot,'program-complete',newCommand);
            if(exec.length===0&&done.length===0)return 'peer-not-executed';
            if(exec.length!==1||done.length>1)return 'peer-duplicate-or-inconsistent';
            if(!done.length)return 'peer-executed-no-completion';
            return done[0].bytes===96?'peer-returned-exact-length':'peer-wrong-length';
        },
        resetAfterVerifiedCycle(){
            const s=target.snapshot();
            a.equal(s.cache.droppedEvents,0);
            a.equal(retired(s),true);
            a.equal(events(s,'exec-command',oldCommand).length,1);
            a.equal(events(s,'exec-command',newCommand).length,1);
            a.equal(events(s,'program-complete',newCommand).length,1);
            target.control({action:'reset-events'});
            a.equal(target.snapshot().cache.droppedEvents,0);
        },
        async evidence(){
            const s=await bounded(s=>events(s,'program-complete',newCommand).length===1&&retired(s));
            const old=events(s,'exec-command',oldCommand), next=events(s,'exec-command',newCommand);
            a.equal(old.length,1);a.equal(next.length,1);
            a.equal(events(s,'program-complete',oldCommand).length,0);
            a.notEqual(old[0].channel,next[0].channel);
            a.equal(events(s,'program-complete',newCommand)[0].bytes,96);
            const ready=s.events.filter(e=>e.type==='client-ready');
            const closed=s.events.filter(e=>e.type==='client-close');
            a.ok(ready.some(e=>e.sequence<old[0].sequence));
            a.ok(closed.some(e=>e.sequence>old[0].sequence&&e.sequence<next[0].sequence));
            a.ok(ready.some(e=>e.sequence>old[0].sequence&&e.sequence<next[0].sequence));
            return {originalExecutions:1,recoveredExecutions:1,recoveredBytes:96,retired:true};
        },
        async close(){
            target.beforeStop();
            target.control({action:'disconnect-clients'});
            await new Promise<void>((resolve,reject)=>{
                const timeout=setTimeout(()=>reject(Error('Owned peer listener failed to retire')),8000);
                target.server.close((err)=>{clearTimeout(timeout);err?reject(err):resolve()});
            });
        }
    };
}
