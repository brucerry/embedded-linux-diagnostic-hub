import assert from 'node:assert/strict';
// This observer does not acknowledge, cancel, or otherwise modify an export.
export function observeExportRetirement(host) {
  assert(host && typeof host==='object' && host.exports instanceof Set && host.legacyExports instanceof Set);
  for(const op of host.legacyExports)assert(host.exports.has(op),'Legacy export not covered by active saves');
  assert.equal(typeof host.ownedResultsExport?.status,'function');
  const owned=host.ownedResultsExport.status();
  assert(['idle','active','unresolved'].includes(owned),'Unknown native export status');
  return {
    exportOwners:Math.max(host.exports.size,Number(owned!=='idle')),
    legacyExports:host.legacyExports.size,
    ownedStatus:owned,
    joined:host.exports.size===0 && owned==='idle'
  };
}
