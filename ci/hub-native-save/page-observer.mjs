import {createHash} from 'node:crypto';
export function observeFrozenAutomationPage(source,path){
  if (!path.endsWith('/src/features/automation/AutomationPage.tsx')) return null;
  const pin='53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2';
  if(createHash('sha256').update(source).digest('hex')!==pin) throw Error('Frozen AutomationPage preimage changed');
  const ref='    latest.current = props;';
  const begin='    const start = async (once = false) => {';
  const end='    };\n    const edit = (id: string, patch: Partial<CommandStep>) =>';
  for(const anchor of [ref,begin,end]) if(source.split(anchor).length!==2) throw Error('Frozen AutomationPage boundary ambiguous');
  const imports="import {trackProductPageRefs as __observeProductPageRefs,trackProductPageRun as __trackProductPageRun} from '/tests/fixtures/memory-product-page-refs';\n";
  const sample='\n    __observeProductPageRefs(flowInspectionId, activityEpoch, {arming, armAttempt, cleanupActivity, cleanupActivityRetirement, cleanupClock, cleanupConsoleResults, pendingClockSamples});';
  const start='    const start = __trackProductPageRun(async (once = false) => {';
  const finish='    });\n'+end.split('\n')[1];
  const code=imports+source.replace(ref,ref+sample).replace(begin,start).replace(end,finish);
  if(code.slice(imports.length).replace(ref+sample,ref).replace(start,begin).replace(finish,end)!==source) throw Error('Overlay changed product body');
  return {code,map:null};
}
