'use strict';
const a=require('node:assert/strict');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const T=10000;
function controls(page,expect,id){
    a.match(id,UUID);
    const scope=page.locator('[aria-label="Stored SSH captures"]');
    const item=scope.getByRole('checkbox',{name:new RegExp('^Select result .+ '+id+'$')});
    const row=scope.getByRole('row').filter({has:item});
    const detail=row.locator('details');
    const label=detail.getByText('Command and prepared request',{exact:true});
    const validate=async()=>{
        await expect(scope.getByRole('heading',{name:'Stored SSH results',exact:true})).toBeVisible({timeout:T});
        await expect(scope.getByRole('checkbox')).toHaveCount(1,{timeout:T});
        await expect(item).toBeEnabled({timeout:T});
        await expect(row).toHaveCount(1,{timeout:T});
    };
    return {
        async open(){
            await validate();await expect(detail).toHaveJSProperty('open',false);
            await label.click({timeout:T});await expect(detail).toHaveJSProperty('open',true);
            await expect(detail.getByText('Capture ID: '+id,{exact:true})).toBeVisible({timeout:T});
            return true;
        },
        async close(){
            await expect(detail).toHaveJSProperty('open',true);
            await label.click({timeout:T});await expect(detail).toHaveJSProperty('open',false);
            await expect(item).toBeVisible({timeout:T});return true;
        },
        async remove(){
            await validate();await expect(item).not.toBeChecked({timeout:T});await item.check({timeout:T});
            const button=scope.getByRole('button',{name:'Delete selected captures',exact:true});
            await expect(button).toBeEnabled({timeout:T});await button.click({timeout:T});
            await expect(scope.getByText('Deleted 1 stored SSH capture.',{exact:true})).toBeVisible({timeout:T});
            await expect(item).toHaveCount(0,{timeout:T});
            await expect(scope.getByRole('checkbox')).toHaveCount(0,{timeout:T});
            return true;
        }
    };
}
module.exports={controls};
