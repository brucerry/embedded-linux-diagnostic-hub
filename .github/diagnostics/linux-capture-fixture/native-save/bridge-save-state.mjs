import assert from 'node:assert/strict';
// The closure supplies the exact current main-process variables.
export async function readSaveState({getRouter,getCapturePromise,observe}) {
  const router=getRouter(),capturing=getCapturePromise();
  assert(router,'Native router unavailable');
  if(!capturing)return observe(router,null);
  const host=await capturing;
  assert(router===getRouter() && capturing===getCapturePromise(),'Capture changed during Save observation');
  assert(host && typeof host==='object','Native host unavailable');
  return observe(router,host);
}
