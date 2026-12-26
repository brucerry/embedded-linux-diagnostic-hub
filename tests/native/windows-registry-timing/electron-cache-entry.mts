// Narrow private host-tool entry for cache path/verification; no product operation.
import { resolveRegistryTimingElectronCache, verifyRegistryTimingElectronCache } from './electron-cache-preflight';
let resolvePhase='entry';
async function main(){
    const args=process.argv.slice(2),local=process.env.LOCALAPPDATA;
    if(!local)throw Error('cache-preflight-refused');
    if(args.length===1&&args[0]==='resolve'){
        const row=await resolveRegistryTimingElectronCache(local,phase=>{resolvePhase=phase;});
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
void main().catch(()=>{
    // Only fixed source-defined resolve stages; never raw errors or values.
    if(process.argv.length===3&&process.argv[2]==='resolve'){
        const allowed=new Set(["entry","runtime","local-appdata","local-realpath","environment","cwd","module-realpaths","lock-manifest-read","lock-version","builder-lock-version","builder-lock-resolved","builder-lock-integrity","builder-lock-dependency","builder-package-read","builder-package-identity","builder-package-dependency","builder-source-read","builder-source-import-count","builder-source-import-bindings","builder-source-import-uses","builder-resolver","nested-entry-resolve","vendor-map-read","vendor-map-digest","stock-options","stock-options-match","cache-module-load","artifact-utils-load","getter-load","artifact-filename","artifact-url","cache-url-format","stock-cache-path","lock-electron-version","lock-electron-integrity","installed-electron-version","lock-getter-version","lock-getter-integrity","installed-getter-version","lock-env-paths-version","lock-env-paths-integrity","installed-env-paths-version","resolve-result"]);
        const phase=allowed.has(resolvePhase)?resolvePhase:'unknown';
        process.stdout.write('HUB_ELECTRON_CACHE_RESOLVE_REFUSED phase='+phase);
    }
    process.exitCode=1;
});
