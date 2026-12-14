import assert from 'node:assert/strict';
import {observeExportRetirement} from './observe-export.mjs';
// The main-process caller must pass the actual router and resolved host (or null).
export function observeExportIngress(router, host) {
  assert(router && typeof router.state==='function','Native export ingress unavailable');
  const ingressStatus=router.state();
  assert(['idle','active','unresolved'].includes(ingressStatus),'Unknown native export ingress state');
  const save=host===null?null:observeExportRetirement(host);
  return {
    ...save,
    ingressStatus,
    exportOwners:Math.max(save?.exportOwners??0,Number(ingressStatus!=='idle')),
    hostObserved:save!==null,
    joined:ingressStatus==='idle' && save?.joined===true,
  };
}
