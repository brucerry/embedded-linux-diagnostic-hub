import {admitRemoveCopy} from './remove-lineage.mjs';
let input='';
for await (const part of process.stdin) {
  input+=part;
  if(input.length>6000) process.exit(2);
}
try {
  const {expected, launcher, child}=JSON.parse(input);
  process.exitCode=admitRemoveCopy(expected,launcher,child)?0:1;
} catch { process.exitCode=2; }
