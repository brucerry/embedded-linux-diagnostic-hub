// Narrow private host-tool entry for cache path/verification; no product operation.
import { resolveRegistryTimingElectronCache, verifyRegistryTimingElectronCache } from './electron-cache-preflight';
async function main(){
    const args=process.argv.slice(2),local=process.env.LOCALAPPDATA;
    if(!local)throw Error('cache-preflight-refused');
    if(args.length===1&&args[0]==='resolve'){
        const row=await resolveRegistryTimingElectronCache(local);
        process.stdout.write(JSON.stringify(row));
        return;
    }
    if(args.length===2&&args[0]==='verify'){
        const row=await verifyRegistryTimingElectronCache(local,args[1]);
        process.stdout.write(JSON.stringify(row));
        return;
    }
    throw Error('cache-preflight-refused');
}
void main().catch(()=>{process.exitCode=1;});
