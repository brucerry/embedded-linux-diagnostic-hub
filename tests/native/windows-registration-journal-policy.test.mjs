import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeRegistrationIntent } from '../../electron/windows-registration-intent.mjs';
import { proposeRegistrationGeneration } from '../../electron/windows-registration-generation.mjs';
import { proposeJournalBoundRegistrationGeneration } from '../../electron/windows-registration-journal-policy.mjs';

const id=n=>'12345678-1234-4abc-8abc-'+String(n).padStart(12,'0');
const account='S-1-5-21-1-2-3-4',root='C:\\Hub',A='a'.repeat(64),B='b'.repeat(64),C='c'.repeat(64);
const versionA='0.6.0-qualification.1',versionB='0.6.0';
const names=['DisplayIcon','DisplayName','DisplayVersion','InstallLocation','NoModify','NoRepair','Publisher','UninstallString'];
const image=v=>names.map((n,j)=>[n,'REG_SZ',[
    root+'\\Diagnostic Hub.exe','Diagnostic Hub '+v+' (12345678)',v,root,'1','1',
    'Diagnostic Hub contributors','"'+root+'\\Uninstall Diagnostic Hub.exe" /ROOT="'+root+'"',
][j]]);
const base={schemaVersion:1,account,installation:id(1),transaction:id(2),operation:id(3),
    root,view:64,action:'fresh',prior:null,nextGeneration:1,pre:null,post:image(versionA),payload:A,inverseOf:null};
const fields=(i,candidateDigest,candidateVersion,oldDigest,oldVersion,kind='install',direction='forward')=>({
    policyVersion:1,account:i.account,installationId:i.installation,transactionId:i.transaction,root:i.root,
    kind,direction,candidateDigest,candidateVersion,oldDigest,oldVersion,
});
const sha=b=>createHash('sha256').update(b).digest('hex');
function input(i,prior=null,history=[]){
    const intentBytes=Buffer.from(encodeRegistrationIntent(i),'utf8');
    return {intentBytes,intentDigest:sha(intentBytes),currentHead:prior?.headBytes??null,
        retainedReceipts:history.map(x=>x.receiptBytes)};
}
const bound=(i,j,p=null,h=[])=>proposeJournalBoundRegistrationGeneration({...input(i,p,h),journalSelection:j});
const algebra=(i,p=null,h=[])=>proposeRegistrationGeneration(input(i,p,h));
const ptr=(i,p)=>({generation:i.nextGeneration,operation:i.operation,receipt:p.receiptDigest});
let n=0;
const ok=b=>{assert.ok(b);++n};
const bad=f=>{assert.throws(f,/^Error: Registration journal policy refused[.]$/);++n};
const first=bound(base,fields(base,A,versionA,null,null));
ok(first.qualification==='unqualified'&&first.journalPolicyVersion===1);
const secondI={...base,action:'repair',transaction:id(4),operation:id(5),
    prior:ptr(base,first),nextGeneration:2,pre:base.post,post:image(versionB),payload:B};
const second=bound(secondI,fields(secondI,B,versionB,A,versionA),first,[first]);
ok(second.receiptDigest!==first.receiptDigest);
const inverse={...secondI,action:'inverse',operation:id(6),prior:ptr(secondI,second),
    nextGeneration:3,pre:secondI.post,post:secondI.pre,payload:A,inverseOf:secondI.operation};
const third=bound(inverse,fields(inverse,B,versionB,A,versionA,'install','inverse'),second,[first,second]);
ok(third.stateDigest===first.stateDigest&&third.receiptDigest!==first.receiptDigest);
// Same physical image/digest repair still needs a fresh setup transaction and operation.
const noop={...secondI,transaction:id(7),operation:id(8),prior:ptr(inverse,third),
    nextGeneration:4,pre:inverse.post,post:inverse.post,payload:A};
const fourth=bound(noop,fields(noop,A,versionA,A,versionA),third,[first,second,third]);
ok(fourth.stateDigest===third.stateDigest&&fourth.receiptDigest!==third.receiptDigest);
const removal={...noop,action:'remove',transaction:id(9),operation:id(10),prior:ptr(noop,fourth),
    nextGeneration:5,pre:noop.post,post:null};
const fifth=bound(removal,fields(removal,A,versionA,A,versionA,'remove'),fourth,[first,second,third,fourth]);
ok(fifth.stateDigest===sha(Buffer.from('null')));
const undoInitial={...base,action:'inverse',operation:id(11),prior:ptr(base,first),
    nextGeneration:2,pre:base.post,post:null,inverseOf:base.operation};
const initialTomb=bound(undoInitial,fields(undoInitial,A,versionA,null,null,'install','inverse'),first,[first]);
ok(initialTomb.stateDigest===fifth.stateDigest&&initialTomb.receiptDigest!==fifth.receiptDigest);

const wrongTxInverse={...inverse,transaction:id(12)};
ok(algebra(wrongTxInverse,second,[first,second]).qualification==='unqualified');
bad(()=>bound(wrongTxInverse,fields(wrongTxInverse,B,versionB,A,versionA,'install','inverse'),second,[first,second]));
const inverseInverse={...inverse,operation:id(13),prior:ptr(inverse,third),nextGeneration:4,
    pre:inverse.post,post:inverse.pre,payload:B,inverseOf:inverse.operation};
ok(algebra(inverseInverse,third,[first,second,third]).qualification==='unqualified');
bad(()=>bound(inverseInverse,fields(inverseInverse,A,versionA,B,versionB,'install','inverse'),third,[first,second,third]));
const inverseRemove={...removal,action:'inverse',operation:id(14),prior:ptr(removal,fifth),
    nextGeneration:6,pre:null,post:removal.pre,inverseOf:removal.operation};
ok(algebra(inverseRemove,fifth,[first,second,third,fourth,fifth]).qualification==='unqualified');
bad(()=>bound(inverseRemove,fields(inverseRemove,A,versionA,A,versionA,'remove','inverse'),fifth,[first,second,third,fourth,fifth]));
const forwardSameTx={...noop,transaction:inverse.transaction};
ok(algebra(forwardSameTx,third,[first,second,third]).qualification==='unqualified');
bad(()=>bound(forwardSameTx,fields(forwardSameTx,A,versionA,A,versionA),third,[first,second,third]));
const laterOldTx={...noop,transaction:base.transaction};
bad(()=>bound(laterOldTx,fields(laterOldTx,A,versionA,A,versionA),third,[first,second,third]));
const txWasOperation={...noop,transaction:base.operation};
ok(algebra(txWasOperation,third,[first,second,third]).qualification==='unqualified');
bad(()=>bound(txWasOperation,fields(txWasOperation,A,versionA,A,versionA),third,[first,second,third]));
const opWasTransaction={...noop,operation:base.transaction};
ok(algebra(opWasTransaction,third,[first,second,third]).qualification==='unqualified');
bad(()=>bound(opWasTransaction,fields(opWasTransaction,A,versionA,A,versionA),third,[first,second,third]));
// A structurally valid generic history with cross-role collision must not be
// accepted just because the current proposed record's UUIDs are new.
const priorRoleCollision={...secondI,transaction:base.operation};
const invalidHistory=algebra(priorRoleCollision,first,[first]);
const later={...noop,transaction:id(15),operation:id(16),prior:ptr(priorRoleCollision,invalidHistory),
    nextGeneration:3,pre:priorRoleCollision.post,post:priorRoleCollision.post,payload:B};
ok(algebra(later,invalidHistory,[first,invalidHistory]).qualification==='unqualified');
bad(()=>bound(later,fields(later,B,versionB,B,versionB),invalidHistory,[first,invalidHistory]));
const txReuseHistory={...secondI,transaction:base.transaction};
const duplicateTransactionHistory=algebra(txReuseHistory,first,[first]);
const afterReuse={...later,prior:ptr(txReuseHistory,duplicateTransactionHistory)};
bad(()=>bound(afterReuse,fields(afterReuse,B,versionB,B,versionB),duplicateTransactionHistory,[first,duplicateTransactionHistory]));

const selected=fields(secondI,B,versionB,A,versionA);
for(const patch of [
    {policyVersion:2},{installationId:id(99)},{transactionId:id(98)},{account:'S-1-5-21-1-2-3-5'},
    {root:'C:\\Other'},{oldDigest:C},{candidateDigest:C},{oldVersion:'0.5.2'},
    {candidateVersion:'0.6.1'},{kind:'remove'},{direction:'inverse'},{oldDigest:null,oldVersion:null},
    {oldVersion:null},{oldDigest:null},{approved:true},
])bad(()=>bound(secondI,{...selected,...patch},first,[first]));
bad(()=>bound({...secondI,payload:C},selected,first,[first]));
bad(()=>bound(inverse,{...fields(inverse,B,versionB,A,versionA,'install','inverse'),candidateDigest:C},second,[first,second]));
bad(()=>bound(inverse,{...fields(inverse,B,versionB,A,versionA,'install','inverse'),oldDigest:C},second,[first,second]));
bad(()=>bound(undoInitial,fields(undoInitial,B,versionA,null,null,'install','inverse'),first,[first]));
bad(()=>bound(removal,fields(removal,A,versionA,A,versionA,'install'),fourth,[first,second,third,fourth]));
bad(()=>bound(removal,fields(removal,A,versionA,A,'0.6.1','remove'),fourth,[first,second,third,fourth]));
bad(()=>bound(removal,fields(removal,B,versionA,A,versionA,'remove'),fourth,[first,second,third,fourth]));
bad(()=>bound(removal,fields(removal,A,versionA,null,null,'remove'),fourth,[first,second,third,fourth]));
bad(()=>bound(removal,fields(removal,A,versionA,A,versionA,'remove'),fifth,[first,second,third,fourth,fifth]));
bad(()=>bound(noop,fields(noop,A,versionA,A,versionA),third,[first,third,second]));
bad(()=>bound(base,fields(base,A,versionA,null,null,'install','inverse')));
bad(()=>proposeJournalBoundRegistrationGeneration({...input(base),journalSelection:fields(base,A,versionA,null,null),legacy:true}));
console.log(n+' pure journal role controls');
