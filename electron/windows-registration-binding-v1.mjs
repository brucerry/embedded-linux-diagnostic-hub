// Source-only structural proposal; no original-worker/native authority,
// registry, filesystem, launch, state change or legacy migration.
import { createHash } from 'node:crypto';
import { decodeRegistrationIntentBytes } from './windows-registration-intent.mjs';

const DOMAIN='dev.diagnostichub.windows-registration.scope.v1';
const VIEW='HKCU:64';
const PRIVATE_SCOPE='SetupRegistrationReceiptsV1';
const MAX_SCOPE=1024;
const MAX_INTENT=65536;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail=()=>{throw Error('Registration binding projection refused.');};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function uuidTextBytesHex(value){
 if(typeof value!=='string'||!UUID.test(value))fail();
 // Left-to-right textual hexadecimal; never reinterpret a Windows GUID.
 const hex=value.replaceAll('-','');
 if(hex.length!==32)fail();
 return hex;
}
function encodeScope(value){
 // Existing exact canonical intent decoder already validates canonical
 // ordinal SID, UUIDv4, original lexical root (not physical path), view64
 // and Unicode scalar validity. No case/NFC/path/scope rewriting.
 if(value.view!==64)fail();
 const chunks=[];let length=0;
 for(const component of [DOMAIN,value.account,value.installation,value.root,VIEW,PRIVATE_SCOPE]){
  if(typeof component!=='string'||component.length===0)fail();
  const bytes=Buffer.from(component,'utf8');
  if(!bytes.length||bytes.length>MAX_SCOPE||length>MAX_SCOPE-4-bytes.length)fail();
  const size=Buffer.alloc(4);size.writeUInt32BE(bytes.length,0);
  chunks.push(size,bytes);length+=4+bytes.length;
 }
 return Buffer.concat(chunks,length);
}

// Structural byte mapping only, never an admitted native IntentBinding.
// Real original owner must independently supply same reviewed/held account,
// canonical root, installation, exact intent bytes and lifecycle authority.
export function proposeRegistrationIntentBindingV1(raw){
 if(!Buffer.isBuffer(raw)||raw.length===0||raw.length>MAX_INTENT)fail();
 // Snapshot actual exact input; do not use a mutable caller buffer after
 // decode, nor pretend a decoded object authenticates its original issuer.
 const bytes=Buffer.from(raw);
 const v=decodeRegistrationIntentBytes(bytes);
 const scope=encodeScope(v);
 return Object.freeze({
  installation:uuidTextBytesHex(v.installation),
  transaction:uuidTextBytesHex(v.transaction),
  operation:uuidTextBytesHex(v.operation),
  scopeDigest:sha(scope),
  canonicalDigest:sha(bytes)
 });
}
