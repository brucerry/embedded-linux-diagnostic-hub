// Dormant private host-local pure renderer entry, never a public worker operation.
// Compiled separately with pinned host toolchain; no filesystem/registry access.
import { renderRegistryTimingRecord } from './registry-timing-host-record';
async function main(){
    const parts: Buffer[]=[];let size=0;
    for await(const value of process.stdin){
        if(!Buffer.isBuffer(value)||value.length>6*1024*1024-size)throw Error('host-metadata-refused');
        size+=value.length;parts.push(value);
    }
    if(!process.stdin.readableEnded||size===0)throw Error('host-metadata-refused');
    const bytes=Buffer.concat(parts,size),text=bytes.toString('utf8');
    if(!Buffer.from(text,'utf8').equals(bytes))throw Error('host-metadata-refused');
    const request=JSON.parse(text);
    if(!request||typeof request!=='object'||Array.isArray(request)||
        Object.keys(request).join(',')!=='descriptor,selected'||
        typeof request.descriptor!=='string')throw Error('host-metadata-refused');
    const descriptor=Buffer.from(request.descriptor,'base64');
    if(descriptor.toString('base64')!==request.descriptor)throw Error('host-metadata-refused');
    const selected=request.selected;
    if(!selected||typeof selected!=='object'||Array.isArray(selected)||
        Object.keys(selected).join(',')!=='nonce,pid,sourceCommit,version,selection')throw Error('host-metadata-refused');
    const result=renderRegistryTimingRecord(descriptor,selected);
    const output=Buffer.from(JSON.stringify({record:result.raw.toString('base64'),
        recordSHA256:result.recordSHA256,grant:result.grant.toString('base64')}),'utf8');
    if(output.length>12000)throw Error('host-metadata-refused');
    await new Promise<void>((resolve,reject)=>process.stdout.write(output,error=>error?reject(error):resolve()));
}
void main().catch(()=>{process.exitCode=1;});
