'use strict';
process.stderr.write('HUB_COOPERATIVE_LAUNCHER_PHASE JS_ENTRY\n');
const { runCooperativeGuestReceipt }=require('/fixture/cooperative-guest-arm-gated.cjs');
runCooperativeGuestReceipt().then(receipt=>{
    process.stdout.write(receipt+'\n');
},()=>{
    process.stderr.write('HUB_COOPERATIVE_GUEST_REFUSED\n');
    process.exitCode=1;
});
