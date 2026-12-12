import assert from 'node:assert/strict';
import {makeNativeResultsActions} from './aggregate-save-renderer.mjs';
import {makeOwnedNativeMainActions} from './aggregate-save-main.mjs';
import {beginAggregateFiles} from './aggregate-save-files.mjs';
import {exerciseAggregateSaveRecovery} from './aggregate-save-sequence.mjs';

/** One diagnostic cycle. Its caller owns the outer process deadline and app cleanup. */
export async function runNativeAggregateSaveCycle({host, captureId, challenge, faultRoot, pid, ticks}) {
    assert.ok(host?.page && host?.application && typeof host?.reportDownload==='function');
    const page=host.page, app=host.application;
    const ui=makeNativeResultsActions(page,captureId);
    const selected={captureIds:[captureId],scope:'selected',format:'text'};
    assert.deepEqual(await ui.selection(),selected);
    const baseline=await host.reportDownload('txt',()=>ui.clickExport());
    const files=await beginAggregateFiles({root:faultRoot,token:challenge,baseline});
    const main=makeOwnedNativeMainActions(app,{faultRoot,challenge,bytes:baseline.length,pid,ticks});
    const view=page.locator('[aria-label="Stored Serial captures"]');
    return exerciseAggregateSaveRecovery({...ui,...main,fileWitness:async()=>files,async waitForNotice(expected){
        assert.ok(expected==='Export saved.'||expected==='Export did not complete; stored captures are retained.');
        const notice=view.getByRole('status').filter({hasText:expected==='Export saved.'?/^Export saved\.$/:/^Export did not complete; stored captures are retained\.$/});
        await notice.waitFor({state:'visible',timeout:10000});
        return (await notice.textContent())?.trim();
    }},{captureId,challenge,bytes:baseline.length});
}
