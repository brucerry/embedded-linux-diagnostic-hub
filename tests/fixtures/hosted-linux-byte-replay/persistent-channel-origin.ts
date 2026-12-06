import {DEVICE_CLOCK_COMMAND} from './shared/diagnostics/device-clock';
type Row={type:string;channel?:number;command?:string};
export function channelOrigin(events:readonly Row[],count:number,command:string){
    if(!Number.isSafeInteger(count)||count<=0||count>64)return 'peer-channel-invalid';
    const active=new Map<number,'exec'|'shell'>();
    const executed=new Map<number,string>();
    for(const e of events){
        if(!['exec-open','shell-open','exec-command','channel-close'].includes(e.type))continue;
        if(!Number.isSafeInteger(e.channel)||e.channel!<=0)return 'peer-channel-invalid';
        const id=e.channel!;
        if(e.type==='exec-open'||e.type==='shell-open'){
            if(active.has(id)||executed.has(id))return 'peer-channel-invalid';
            active.set(id,e.type==='exec-open'?'exec':'shell');
        }else if(e.type==='exec-command'){
            if(active.get(id)!=='exec'||executed.has(id)||typeof e.command!=='string')return 'peer-channel-invalid';
            executed.set(id,e.command);
        }else{
            if(!active.delete(id))return 'peer-channel-invalid';
        }
    }
    if(active.size!==count)return 'peer-channel-invalid';
    const kinds=new Set<string>();
    for(const [id,kind] of active){
        const raw=executed.get(id);
        kinds.add(kind==='shell'?'shell':raw===command?'capture':raw?.endsWith(DEVICE_CLOCK_COMMAND)?'clock':raw===undefined?'unknown':'ancillary');
    }
    return kinds.size===1?'peer-channel-'+[...kinds][0]:'peer-channel-mixed';
}

/** The mounted UI prewarms exactly one regular terminal for a connected device. */
export function expectedUiChannels(events:readonly Row[],count:number,command:string,finished:boolean){
    const opened=events.filter(e=>e.type==='shell-open');
    if(opened.length!==1||!Number.isSafeInteger(opened[0].channel))return false;
    const shell=opened[0].channel!;
    if(events.some(e=>['shell-input','shell-enter','shell-command'].includes(e.type)))return false;
    const closure=new Map<number,number>();
    for(const e of events){
        if(e.type!=='channel-close'||e.channel===undefined)continue;
        closure.set(e.channel,(closure.get(e.channel)??0)+1);
    }
    const closed=(id:number)=>closure.get(id)??0;
    if(closed(shell)!==(finished?1:0))return false;
    const captured=events.filter(e=>e.type==='exec-command'&&e.command===command);
    for(const e of captured){
        if(!Number.isSafeInteger(e.channel)||e.channel===shell||closed(e.channel!)!==1)return false;
    }
    if(finished)return count===0;
    return count===1&&channelOrigin(events,count,command)==='peer-channel-shell';
}
