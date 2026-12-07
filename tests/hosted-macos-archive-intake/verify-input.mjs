import { verifyExpanded } from './verify-expanded.mjs';
try {
  let input='';
  for await (const chunk of process.stdin) {
    input+=chunk.toString('utf8');
    if (Buffer.byteLength(input)>4096) throw new Error();
  }
  const r=await verifyExpanded(process.argv[2],JSON.parse(input),
    {zipQuarantine:'browser-marked',bundleQuarantine:'absent'});
  // The caller reads real native xattrs separately. The placeholder is not output.
  process.stdout.write(JSON.stringify({archiveSHA256:r.archiveSHA256,bytes:r.bytes,payloadIdentity:r.payloadIdentity}));
} catch { process.exitCode=1; }
