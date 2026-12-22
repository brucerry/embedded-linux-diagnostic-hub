import assert from 'node:assert/strict';
const created=/^[1-9][0-9]{0,18}$/;
const pid=/^[1-9][0-9]*$/;
const positive=(value)=>Number.isSafeInteger(value)&&value>0;
const actorPattern='\\{"pid":([1-9][0-9]*),"created":"([1-9][0-9]{0,18})","imageVerified":true';
function actor(fields,offset,measured=false) {
    const p=Number(fields[offset]), c=fields[offset+1];
    assert.ok(pid.test(fields[offset])&&positive(p)&&p>1&&created.test(c)&&BigInt(c)<=9223372036854775807n);
    const out={pid:p,created:c,imageVerified:true};
    if(measured){
        const ws=Number(fields[offset+2]),pc=Number(fields[offset+3]);
        assert.ok(positive(ws)&&positive(pc));
        Object.assign(out,{workingSetBytes:ws,privateCommitBytes:pc});
    }
    return out;
}
export function parseStockLine(line,kind,expected) {
    if(kind==='wrong-instance') {assert.equal(line,'{"kind":"wrong-instance"}');return;}
    if(kind==='retired') {assert.equal(line,'{"kind":"retired","main":"exited-instance","renderer":"exited-instance"}');return;}
    assert.ok(kind==='bound'||kind==='sample');
    const tail=kind==='sample'?',"workingSetBytes":([1-9][0-9]*),"privateCommitBytes":([1-9][0-9]*)\\}':'\\}';
    const m=new RegExp('^\\{"kind":"'+kind+'","main":'+actorPattern+tail+',"renderer":'+actorPattern+tail+'\\}$').exec(line);
    assert.ok(m);
    const main=actor(m,1,kind==='sample'),renderer=actor(m,kind==='sample'?5:3,kind==='sample');
    assert.equal(main.pid,expected.main);assert.equal(renderer.pid,expected.renderer);assert.notEqual(main.pid,renderer.pid);
    assert.ok(BigInt(main.created)<BigInt(renderer.created));
    if(kind==='sample') { assert.equal(main.created,expected.mainCreated);assert.equal(renderer.created,expected.rendererCreated);}
    return {main,renderer};
}
export function stockOwnedRow(native,managed,role) {
    assert.ok(role==='main'||role==='window-renderer');
    assert.equal(native.imageVerified,true);
    assert.ok(positive(native.workingSetBytes)&&positive(native.privateCommitBytes));
    assert.ok(positive(managed.usedSize)&&positive(managed.totalSize)&&managed.usedSize<=managed.totalSize);
    const main=role==='main';
    assert.equal(managed.probe,main?'electron-main-process-memoryUsage':'renderer-CDP-Runtime.getHeapUsage');
    if(main) for(const x of [managed.externalBytes,managed.arrayBuffersBytes])assert.ok(Number.isSafeInteger(x)&&x>=0);
    return {pid:native.pid,created:native.created,role,state:'running',rssBytes:native.workingSetBytes,privateCommitBytes:native.privateCommitBytes,
        heapUsedBytes:managed.usedSize,heapTotalBytes:managed.totalSize,externalBytes:main?managed.externalBytes:null,arrayBuffersBytes:main?managed.arrayBuffersBytes:null,
        sources:{native:'K32GetProcessMemoryInfo/PROCESS_MEMORY_COUNTERS_EX',identity:'retained native handle/GetProcessTimes/FILETIME; actual executable independently matched',managed:managed.probe},
        unsupported:main?[]:['CDP probe does not separate renderer external and ArrayBuffer bytes']};
}

/** A valid retired frame is not sufficient: all subsequent stdout must be EOF. */
export function assertStockEOF(pending,next) {
    assert.equal(pending,'');assert.equal(next.done,true);
}

export function ownedEndpointLine(line){
    const main=/^Debugger listening on (ws:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(line);
    const browser=/^DevTools listening on (ws:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/devtools\/browser\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(line);
    if(line.startsWith('Debugger listening on ')&&!main||line.startsWith('DevTools listening on ')&&!browser)throw Error('Owned endpoint refused.');
    const match=main??browser;
    if(!match)return null;
    if(Number(match[2])>65535)throw Error('Owned endpoint port refused.');
    return {kind:main?'main':'browser',url:match[1]};
}
