'use strict';
const a=require('node:assert/strict');
const T=10000, LABEL='hub-preview-pair-fixture', OTHER='hub-preview-pair-excluded';
function assertPreviewText(value){
    a.equal(value,'A'.repeat(64)+'\n[stderr]\n'+'B'.repeat(32));
}
function previewControls(page,expect,mode){
    a.ok(['match','exclude'].includes(mode));
    const scope=page.getByRole('region',{name:'Automation',exact:true}).locator('[aria-label="Stored SSH captures"]');
    const field=scope.getByRole('textbox',{name:'Result command filter',exact:true});
    const value=mode==='match'?LABEL:OTHER;
    const visibleRows=scope.locator('tbody tr[data-capture-id]');
    const ready=async()=>expect(scope.locator('.automation-results')).toHaveAttribute('aria-busy','false',{timeout:T});
    const refresh=async()=>{
        const button=scope.getByRole('button',{name:'Refresh stored results',exact:true});
        await expect(button).toBeEnabled({timeout:T});
        await button.click({timeout:T});
        await ready();
    };
    return {
        async arm(){
            await expect(field).toBeVisible({timeout:T});
            if(await field.inputValue()!==value)await field.fill(value,{timeout:T});
            await expect(field).toHaveValue(value,{timeout:T});
            await ready(); await expect(visibleRows).toHaveCount(0,{timeout:T});
        },
        async observe(record){
            a.equal(record.header.name,LABEL);
            a.match(record.id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
            await expect(field).toHaveValue(value,{timeout:T});
            await refresh();
            if(mode==='exclude'){
                await expect(visibleRows).toHaveCount(0,{timeout:T});
                return false;
            }
            await expect(visibleRows).toHaveCount(1,{timeout:T});
            const row=scope.locator('tbody tr[data-capture-id="'+record.id+'"]');
            await expect(row).toHaveCount(1,{timeout:T});
            await expect(row.locator('details')).toHaveJSProperty('open',false,{timeout:T});
            assertPreviewText(await row.locator('td').last().locator('pre').textContent({timeout:T}));
            return true;
        },
        async remove(id){
            const x=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),id);
            a.equal(x.ok,true);
            await refresh();
            await expect(visibleRows).toHaveCount(0,{timeout:T});
            return true;
        },
    };
}
module.exports={previewControls,assertPreviewText,LABEL,OTHER};
