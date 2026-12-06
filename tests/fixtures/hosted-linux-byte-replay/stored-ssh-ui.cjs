'use strict';
const a=require('node:assert/strict');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const T=10000;
function controls(page,expect,id,stage=()=>{}){
    a.match(id,UUID);
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    const scope=flow.locator('[aria-label="Stored SSH captures"]');
    // The catalog UUID is also stamped on the real row; never start a nested
    // row lookup with a panel-scoped selector, which requires a panel inside the row.
    const row=scope.locator('tbody tr[data-capture-id="'+id+'"]');
    const item=row.getByRole('checkbox',{name:new RegExp('^Select result .+ '+id+'$')});
    const detail=row.locator('details');
    const label=detail.locator('summary');
    const validate=async()=>{
        stage('stored-panel-visible');
        await expect(scope.getByRole('heading',{name:'Stored SSH results',exact:true})).toBeVisible({timeout:T});
        stage('stored-row-admission');
        await expect(scope.getByRole('checkbox')).toHaveCount(1,{timeout:T});
        await expect(row).toHaveCount(1,{timeout:T});
        await expect(item).toBeEnabled({timeout:T});
    };
    return {
        async open(){
            await validate();
            stage('stored-details-before');
            await expect(label).toHaveText('Command and prepared request',{timeout:T});
            await expect(detail).toHaveJSProperty('open',false,{timeout:T});
            stage('stored-details-click');
            await label.click({timeout:T});await expect(detail).toHaveJSProperty('open',true,{timeout:T});
            stage('stored-details-id');
            await expect(detail.getByText('Capture ID: '+id,{exact:true})).toBeVisible({timeout:T});
            return true;
        },
        async close(){
            stage('stored-details-close');
            await expect(detail).toHaveJSProperty('open',true,{timeout:T});
            await label.click({timeout:T});await expect(detail).toHaveJSProperty('open',false,{timeout:T});
            await expect(item).toBeVisible({timeout:T});return true;
        },
        async removeViaStorage(){
            await validate();
            stage('stored-direct-delete');
            await expect(item).not.toBeChecked({timeout:T});
            const response=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),id);
            a.equal(response.ok,true);
            stage('stored-direct-refresh');
            const refresh=scope.getByRole('button',{name:'Refresh stored results',exact:true});
            await expect(refresh).toBeEnabled({timeout:T});await refresh.click({timeout:T});
            await expect(scope.getByRole('checkbox')).toHaveCount(0,{timeout:T});
            await expect(row).toHaveCount(0,{timeout:T});
            return true;
        },
        async remove(){
            await validate();
            stage('stored-selection');
            await expect(item).not.toBeChecked({timeout:T});await item.check({timeout:T});
            const button=scope.getByRole('button',{name:'Delete selected captures',exact:true});
            await expect(button).toBeEnabled({timeout:T});
            stage('stored-delete-click');
            await button.click({timeout:T});
            stage('stored-delete-receipt');
            await expect(scope.getByText('Deleted 1 stored SSH capture.',{exact:true})).toBeVisible({timeout:T});
            await expect(item).toHaveCount(0,{timeout:T});
            await expect(scope.getByRole('checkbox')).toHaveCount(0,{timeout:T});
            return true;
        }
    };
}
module.exports={controls};
