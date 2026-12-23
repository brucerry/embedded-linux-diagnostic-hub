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

const nativePhases=new Set(['preflight','self-image','self-token','self-session','parent-id','target-handle','target-birth','target-image','target-wait','target-running','target-token','target-memory','target-recheck']);
const tokenStages=new Set(["open","user-api","user-length","user-expected","user-sid-bounds","user-sid-parse","user-sid-match","elevation-api","elevation-length","elevation-value","elevation-type-api","elevation-type-length","elevation-type-value","integrity-api","integrity-length","integrity-sid-bounds","integrity-sid-parse","integrity-sid-match","groups-api","groups-length","groups-count","admin-sid-build","group-sid-bounds","admin-group-match"]);
/** Only exact finite phases; never return arbitrary native stderr or token data. */
export function nativeFailureMarker(stderr) {
    const match=/^HUB_WINDOWS_NATIVE_PROBE_FAIL=([a-z-]+)(?: TOKEN_STAGE=([a-z-]+))?\r?\n?$/.exec(stderr);
    if(!match||!nativePhases.has(match[1])) return {phase:'native-child-exit',tokenStage:undefined};
    const token=match[1]==='self-token'||match[1]==='target-token';
    if(token ? !tokenStages.has(match[2]) : match[2]!==undefined)
        return {phase:'native-child-exit',tokenStage:undefined};
    return {phase:'native-'+match[1],tokenStage:token?match[2]:undefined};
}
