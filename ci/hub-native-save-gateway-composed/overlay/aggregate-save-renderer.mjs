import assert from 'node:assert/strict';

export function readSelectedTextScope(view) {
    const results=view.querySelector('.automation-results[aria-busy="false"]');
    const scope=view.querySelector('select[aria-label="Export scope"]');
    const format=view.querySelector('select[aria-label="Export format"]');
    const row=results?.querySelectorAll('tbody tr[data-capture-id] input:checked');
    if (!row || row.length!==1 || scope?.value!=='selected' || format?.value!=='text' ||
        scope.querySelector('option[value="selected"]')?.textContent.trim()!=='Selected (1, including other pages)')
        return null;
    const id=row[0].closest('tr[data-capture-id]')?.getAttribute('data-capture-id');
    return id ? { captureIds:[id], scope:'selected', format:'text' } : null;
}

// A failure records only which observer predicates failed, not capture data.
export function readSelectedTextPredicates(view, expectedId) {
    const results = view.querySelector('.automation-results');
    const rows = results?.querySelectorAll('tbody tr[data-capture-id] input:checked');
    const scope = view.querySelector('select[aria-label="Export scope"]');
    return {
        resultsPresent: Boolean(results),
        resultsIdle: results?.getAttribute('aria-busy') === 'false',
        oneVisibleChecked: rows?.length === 1,
        expectedIdChecked: rows?.length === 1 && rows[0].closest('tr[data-capture-id]')?.getAttribute('data-capture-id') === expectedId,
        scopeSelected: scope?.value === 'selected',
        formatText: view.querySelector('select[aria-label="Export format"]')?.value === 'text',
        globalSelectionExact: scope?.querySelector('option[value="selected"]')?.textContent.trim() === 'Selected (1, including other pages)',
    };
}

export function makeNativeResultsActions(page, captureId) {
    assert.match(captureId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const view=page.locator('[aria-label="Stored Serial captures"]');
    const button=view.getByRole('button',{name:'Download QA results',exact:true});
    const selection=async()=>{
        assert.equal(await view.count(),1,'expected exactly one native Serial Results view');
        const results=view.locator('.automation-results[aria-busy="false"]');
        try {
            await results.waitFor({state:'visible',timeout:4000});
        } catch {
            const diagnostics = await view.evaluate(readSelectedTextPredicates,captureId);
            throw Error('Save selection never reached idle: '+JSON.stringify(diagnostics));
        }
        const actual = await view.evaluate(readSelectedTextScope);
        if (!actual || actual.captureIds[0] !== captureId) {
            const diagnostics = await view.evaluate(readSelectedTextPredicates,captureId);
            throw Error('Save exact selection mismatch: '+JSON.stringify(diagnostics));
        }
        return actual;
    };
    return Object.freeze({selection,async clickExport(){
        assert.deepEqual(await selection(),{captureIds:[captureId],scope:'selected',format:'text'});
        await button.click({timeout:3500});
    }});
}
