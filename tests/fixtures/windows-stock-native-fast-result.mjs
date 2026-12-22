/** Strict private native probe result, fixed schema, no paths or raw output. */
export function nativeProbeResult(operation,text,pid) {
    if(operation==="sample") {
        const m=/^\{"pid":([1-9][0-9]*),"created":"([1-9][0-9]{0,18})","workingSetBytes":([1-9][0-9]*),"privateCommitBytes":([1-9][0-9]*)\}\r?\n$/.exec(text);
        if(!m||Number(m[1])!==pid||!Number.isSafeInteger(pid)||pid<2) throw Error("Native sample identity refused.");
        const created=m[2],workingSetBytes=Number(m[3]),privateCommitBytes=Number(m[4]);
        if(BigInt(created)>9223372036854775807n||!Number.isSafeInteger(workingSetBytes)||!Number.isSafeInteger(privateCommitBytes)) throw Error("Native sample bounds refused.");
        return {pid,created,workingSetBytes,privateCommitBytes};
    }
    if(operation==="retired") {
        const m=/^\{"state":"(still-running|different-instance|exited-instance)"\}\r?\n$/.exec(text);
        if(!m) throw Error("Native instance state refused.");
        return {state:m[1]};
    }
    throw Error("Unknown native operation.");
}
