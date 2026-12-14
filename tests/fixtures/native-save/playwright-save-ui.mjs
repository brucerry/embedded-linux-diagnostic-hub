// Test-only adapter using accessible controls from the native Results pane.
export async function prepareSaveUi(page,expect){
  await page.getByLabel('Export format',{exact:true}).selectOption('json');
  const download=page.getByRole('button',{name:'Download QA results',exact:true});
  const cancel=page.getByRole('button',{name:'Cancel export',exact:true});
  return {
    start:()=>download.click({timeout:8000}),
    async waitHeld(port){
      await expect.poll(async()=>JSON.stringify(await port.state()),{timeout:8000})
        .toBe(JSON.stringify({count:1,held:true}));
      await expect(cancel).toBeVisible({timeout:8000});
    },
    async cancel(){
      await cancel.click({timeout:8000});
      await expect(download).toBeDisabled({timeout:8000});
    },
    async waitNotice(message){
      await expect(page.getByText(message,{exact:true})).toBeVisible({timeout:message==='Export saved.'?100000:12000});
      await expect(download).toBeEnabled({timeout:8000});
    }
  };
}
