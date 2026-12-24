import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeRegistrationIntent } from '../../electron/windows-registration-intent.mjs';
import { proposeRegistrationGeneration } from '../../electron/windows-registration-generation.mjs';

const account='S-1-5-21-1-2-3-4';
const uuid=n=>'12345678-1234-4abc-8abc-'+String(n).padStart(12,'0');
const root='C:\\測試😀\\Hub\u2028';
const payloadA='a'.repeat(64), payloadB='b'.repeat(64);
const names=['DisplayIcon','DisplayName','DisplayVersion','InstallLocation',
    'NoModify','NoRepair','Publisher','UninstallString'];
const image=(version,r=root,id=uuid(1))=>names.map((n,j)=>[n,'REG_SZ',[
    r+'\\Diagnostic Hub.exe','Diagnostic Hub '+version+' ('+id.slice(0,8)+')',version,r,
    '1','1','Diagnostic Hub contributors','"'+r+'\\Uninstall Diagnostic Hub.exe" /ROOT="'+r+'"',
][j]]);
const fresh={
    schemaVersion:1, account, installation:uuid(1), transaction:uuid(2), operation:uuid(3),
    root, view:64, action:'fresh', prior:null, nextGeneration:1, pre:null,
    post:image('0.6.0-qualification.1'), payload:payloadA, inverseOf:null,
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const raw=i=>Buffer.from(encodeRegistrationIntent(i),'utf8');
const proposal=(i,head=null,history=[])=>{
    const intentBytes=raw(i);
    return proposeRegistrationGeneration({intentBytes,intentDigest:sha(intentBytes),
        currentHead:head,retainedReceipts:history});
};
const pointer=(i,p)=>({generation:i.nextGeneration,operation:i.operation,receipt:p.receiptDigest});
let n=0;
const ok=b=>{assert.ok(b);++n};
const bad=f=>{assert.throws(f);++n};
const refused=f=>{assert.throws(f,/^Error: Registration generation refused[.]$/);++n};

const one=proposal(fresh);
ok(one.qualification==='unqualified');
ok(one.intentDigest===sha(raw(fresh)));
ok(one.receiptDigest===sha(one.receiptBytes));
ok(one.stateDigest===sha(Buffer.from(JSON.stringify(fresh.post))));
ok(one.receiptBytes.toString('utf8')===
    '{"schemaVersion":1,"assertion":"transactional-postimage","intent":'+encodeRegistrationIntent(fresh)+'}');
ok(JSON.stringify(JSON.parse(one.headBytes.toString('utf8')))===one.headBytes.toString('utf8'));
const expectedHead={schemaVersion:1,account,installation:fresh.installation,root,view:64,
    generation:1,operation:fresh.operation,receipt:one.receiptDigest,state:one.stateDigest};
ok(one.headBytes.equals(Buffer.from(JSON.stringify(expectedHead))));

const repair={...fresh, transaction:uuid(4), operation:uuid(5), action:'repair',
    prior:pointer(fresh,one), nextGeneration:2, pre:fresh.post, post:image('0.6.0'),payload:payloadB};
const two=proposal(repair,one.headBytes,[one.receiptBytes]);
ok(two.receiptDigest!==one.receiptDigest);
const noOp={...repair,transaction:uuid(6),operation:uuid(7),prior:pointer(repair,two),
    nextGeneration:3,pre:repair.post,post:repair.post};
const three=proposal(noOp,two.headBytes,[one.receiptBytes,two.receiptBytes]);
ok(three.stateDigest===two.stateDigest&&three.receiptDigest!==two.receiptDigest&&
    !three.headBytes.equals(two.headBytes));
const inverseUpdate={...repair,action:'inverse',transaction:uuid(8),operation:uuid(9),
    prior:pointer(repair,two),nextGeneration:3,pre:repair.post,post:repair.pre,
    inverseOf:repair.operation,payload:payloadA};
const inv=proposal(inverseUpdate,two.headBytes,[one.receiptBytes,two.receiptBytes]);
ok(inv.stateDigest===one.stateDigest&&inv.receiptDigest!==one.receiptDigest);
const remove={...noOp,action:'remove',transaction:uuid(10),operation:uuid(11),
    prior:pointer(noOp,three),nextGeneration:4,pre:noOp.post,post:null};
const four=proposal(remove,three.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes]);
ok(four.stateDigest===sha(Buffer.from('null')));
const restore={...remove,action:'inverse',transaction:uuid(12),operation:uuid(13),
    prior:pointer(remove,four),nextGeneration:5,pre:null,post:remove.pre,inverseOf:remove.operation};
const five=proposal(restore,four.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes,four.receiptBytes]);
ok(five.stateDigest===three.stateDigest&&five.receiptDigest!==three.receiptDigest);
const undoFresh={...fresh,action:'inverse',transaction:uuid(14),operation:uuid(15),
    prior:pointer(fresh,one),nextGeneration:2,pre:fresh.post,post:null,inverseOf:fresh.operation};
const tomb=proposal(undoFresh,one.headBytes,[one.receiptBytes]);
ok(tomb.stateDigest===four.stateDigest&&tomb.receiptDigest!==four.receiptDigest);
const undoUndo={...undoFresh,transaction:uuid(16),operation:uuid(17),prior:pointer(undoFresh,tomb),
    nextGeneration:3,pre:null,post:fresh.post,inverseOf:undoFresh.operation};
ok(proposal(undoUndo,tomb.headBytes,[one.receiptBytes,tomb.receiptBytes]).stateDigest===one.stateDigest);

for(const wrong of [
    {...fresh,post:fresh.post.map((r,j)=>j===0?[r[0],r[1],'different.exe']:r)},
    {...fresh,post:image('0.6.0+meta')},{...fresh,post:image('0.6.0-01')},
    {...fresh,post:image('9007199254740992.0.0')},
]) bad(()=>proposal(wrong));
for(const wrong of [
    {...repair,prior:{...repair.prior,receipt:'d'.repeat(64)}},
    {...repair,prior:{...repair.prior,operation:uuid(90)}},
    {...repair,account:'S-1-5-21-1-2-3-5'},
    {...repair,root:'C:\\Other',pre:image('0.6.0-qualification.1','C:\\Other'),
        post:image('0.6.0','C:\\Other')},
    {...repair,pre:image('0.5.2')},
    {...repair,installation:uuid(19),pre:image('0.6.0-qualification.1',root,uuid(19)),
        post:image('0.6.0',root,uuid(19))},
]) bad(()=>proposal(wrong,one.headBytes,[one.receiptBytes]));
bad(()=>proposal(repair,null,[]));
bad(()=>proposal(repair,one.headBytes,[]));
bad(()=>proposal(repair,null,[one.receiptBytes]));
bad(()=>proposal(fresh,one.headBytes,[one.receiptBytes]));
bad(()=>proposal(repair,Buffer.from(one.headBytes.toString()+'\n'),[one.receiptBytes]));
bad(()=>proposal(repair,one.headBytes,[Buffer.from(one.receiptBytes.toString()+'\n')]));
bad(()=>proposal(noOp,two.headBytes,[two.receiptBytes,one.receiptBytes]));
bad(()=>proposal(noOp,two.headBytes,[one.receiptBytes,one.receiptBytes]));
bad(()=>proposal(noOp,one.headBytes,[one.receiptBytes,two.receiptBytes]));
bad(()=>proposal({...noOp,operation:fresh.operation},two.headBytes,[one.receiptBytes,two.receiptBytes]));
bad(()=>proposal({...inverseUpdate,post:image('0.5.2')},two.headBytes,[one.receiptBytes,two.receiptBytes]));
bad(()=>proposal({...inverseUpdate,payload:payloadB},two.headBytes,[one.receiptBytes,two.receiptBytes]));
bad(()=>proposal({...remove,payload:'c'.repeat(64)},three.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes]));
bad(()=>proposal({...restore,payload:payloadA},four.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes,four.receiptBytes]));
bad(()=>proposal(restore,four.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes]));
bad(()=>proposal(fresh,four.headBytes,[one.receiptBytes,two.receiptBytes,three.receiptBytes,four.receiptBytes]));
bad(()=>proposal(noOp,two.headBytes,[one.receiptBytes,Buffer.from(two.receiptBytes.toString().replace('transactional-postimage','committed'))]));
const dishonest={...expectedHead,state:'f'.repeat(64)};
bad(()=>proposal(repair,Buffer.from(JSON.stringify(dishonest)),[one.receiptBytes]));
bad(()=>proposal(repair,one.headBytes,[Buffer.from([255])]));
bad(()=>proposal(repair,one.headBytes,[Buffer.alloc(65700)]));
bad(()=>proposal(repair,one.headBytes,new Array(1)));
bad(()=>proposal(repair,one.headBytes,Array(256).fill(one.receiptBytes)));
const iBytes=raw(fresh);
refused(()=>proposeRegistrationGeneration({intentBytes:iBytes,intentDigest:'d'.repeat(64),
    currentHead:null,retainedReceipts:[]}));
const padded=Buffer.from(iBytes.toString()+' ');
refused(()=>proposeRegistrationGeneration({intentBytes:padded,intentDigest:sha(padded),
    currentHead:null,retainedReceipts:[]}));
const badUtf8=Buffer.from([255]);
refused(()=>proposeRegistrationGeneration({intentBytes:badUtf8,intentDigest:sha(badUtf8),
    currentHead:null,retainedReceipts:[]}));
refused(()=>proposeRegistrationGeneration({intentBytes:iBytes,intentDigest:sha(iBytes),
    currentHead:Buffer.from([255]),retainedReceipts:[]}));
const original=Buffer.from(one.receiptBytes);
const secondProposal=proposal(fresh);
secondProposal.receiptBytes[0]=0;
ok(one.receiptBytes.equals(original));
console.log(n+' pure draft generation controls');
