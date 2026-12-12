import {NativeExportCancelled,saveCaptureExport,type NativeCaptureStore} from './capture-store';
import {streamCaptureReport,type CaptureReportFormat,type CaptureReportScope} from '../shared/capture-report';
import {captureScope} from '../shared/capture-query';

export async function cancellableNativeExport(
    store:NativeCaptureStore,
    trustedDestination:()=>Promise<string|null>,
    format:CaptureReportFormat,
    input:CaptureReportScope,
    signal:AbortSignal,
    probe?: (source:AsyncIterable<Uint8Array>)=>AsyncIterable<Uint8Array>,
):Promise<'saved'|'cancelled'|'dismissed'> {
    const scope=captureScope(input);
    if(signal.aborted)return 'cancelled';
    const pin=await store.pin();
    try{
        if(signal.aborted)return 'cancelled';
        const destination=await trustedDestination();
        if(!destination)return 'dismissed';
        if(signal.aborted)return 'cancelled';
        const source=streamCaptureReport(store,format,scope,pin.through);
        await saveCaptureExport(destination,probe?probe(source):source,true,signal);
        return 'saved';
    } catch(error){
        if(error instanceof NativeExportCancelled)return 'cancelled';
        throw error;
    } finally{
        await pin.release();
    }
}
