import {readFile,stat} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [kind,file,code]=process.argv.slice(2);
assert.ok(['control','hub'].includes(kind) && /^[0-9]{1,3}$/.test(code));
assert.ok((await stat(file)).size<4194304,'Launch trace exceeded the bound');
const trace=await readFile(file,'utf8');
const signal=/signal=(SIG[A-Z0-9]+)/.exec(trace)?.[1];
const sandbox=/No usable sandbox|SUID sandbox helper binary|Failed to move to new namespace|Sandboxing cannot continue/i.test(trace);
const display=/Unable to open X display|Missing X server|could not connect to display|xvfb-run: error/i.test(trace);
const library=/error while loading shared libraries/i.test(trace);
const mainError=/App threw an error during load|Cannot find module|Uncaught Exception/i.test(trace);
const controlReady=trace.includes('HUB_MINIMAL_ELECTRON_WINDOW_READY=1');
console.log(JSON.stringify({kind,exit:Number(code),signal:signal??null,sandbox,display,library,mainError,controlReady,
    launchTracePresent:/pw:browser.*<(launched|launching)>/.test(trace),runtimeCase:kind==='hub' && code==='0'}));
