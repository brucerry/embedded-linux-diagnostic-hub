import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
const repo='/workspace/shared/recover-1717.IoRYHN/hub';
const main=path.join(repo,'electron/main.ts');
const helper=fileURLToPath(new URL('./native-ack-witness.mjs',import.meta.url));
const digest=value=>createHash('sha256').update(value).digest('hex');
const pins={
    source:'b0dce4557c71fcbb11725f03b139730d92db31a8e94ed2b2f9b4f8422da5ccd4',
    helper:'b4e0eaaf9450807342f524fe3c1216a7d0b231a6c8ca85b15548f275ae19f6d0',
};
export function instrument(source, witnessModule) {
    if(digest(source)!==pins.source || digest(witnessModule)!==pins.helper) throw Error('Frozen test input mismatch');
    const anchor='                return ssh.automationStream(checked);';
    if(source.split(anchor).length!==2) throw Error('Ambiguous validated SSH dispatch');
    const hook=
        '                return Promise.resolve(ssh.automationStream(checked)).then((result) => {\n'+
        '                    __privatePrefixAck.observe(checked, result);\n'+
        '                    return result;\n'+
        '                });';
    return 'import { nativeAckWitness } from '+JSON.stringify(helper)+';\n'+
        'const __privatePrefixAck = nativeAckWitness("hub-fixture-saved-prefix-loss");\n'+
        source.replace(anchor,hook);
}
// Main-process accessor for the dedicated test runner. There is no renderer IPC.
export function attachPrivateSnapshot(overlay) {
    const anchor="    app.on('window-all-closed', () => app.quit());";
    if(overlay.split(anchor).length!==2 || overlay.includes('__privatePrefixAckSnapshot'))
        throw Error('Private snapshot boundary absent or duplicated');
    return overlay.replace(anchor,
        '    Object.defineProperty(globalThis, "__privatePrefixAckSnapshot", {value: () => Object.freeze(__privatePrefixAck.snapshot()), writable: false, configurable: false, enumerable: false});\n'+anchor);
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
    const source=await readFile(main,'utf8'), witness=await readFile(helper,'utf8');
    const overlay=attachPrivateSnapshot(instrument(source,witness));
    const {build}=await import(pathToFileURL(path.join(repo,'node_modules/esbuild/lib/main.js')));
    const out=await build({absWorkingDir:repo,entryPoints:[main],bundle:true,write:false,platform:'node',format:'cjs',
        external:['electron','ssh2'],plugins:[{name:'isolated-prefix-observer',setup(b){
            b.onLoad({filter:/\/electron\/main\.ts$/},({path:file})=>{
                if(file!==main)throw Error('Unexpected entry point');
                return {contents:overlay,loader:'ts',resolveDir:path.dirname(main)};
            });
        }}]});
    if(out.outputFiles.length!==1 || !out.outputFiles[0].text.includes('hub-fixture-saved-prefix-loss')) throw Error('Missing observer');
    console.log(JSON.stringify({sourceSha256:pins.source,helperSha256:pins.helper,
        testBundleSha256:digest(out.outputFiles[0].contents),bytes:out.outputFiles[0].contents.length,
        runtimeExecuted:false}));
}
