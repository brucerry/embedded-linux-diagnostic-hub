import { encodeRegistrationIntent, decodeRegistrationIntent, dormantRegistrationBarrier, digestRegistrationIntent, decodeRegistrationIntentBytes } from '../../electron/windows-registration-intent.mjs';
const OWN=["DisplayIcon","DisplayName","DisplayVersion","InstallLocation","NoModify","NoRepair","Publisher","UninstallString"];
const normalizeRegistrationIntent=v=>JSON.parse(encodeRegistrationIntent(v));
const utf8Bytes=s=>Buffer.byteLength(s,'utf8');
const id=n=>"12345678-1234-4abc-8abc-"+String(n).padStart(12,"0");
const r="C:\\Hub",row=OWN.map(n=>[n,"REG_SZ",n==="InstallLocation"?r:"v"]);
const v={schemaVersion:1,account:"S-1-5-21-1-2-3-4",installation:id(1),transaction:id(2),operation:id(3),root:r,view:64,action:"fresh",prior:null,nextGeneration:1,pre:null,post:row,payload:"a".repeat(64),inverseOf:null};
let n=0;const ok=(b)=>{if(!b)throw Error("test");n++};
const bad=(f)=>{let rejected=false;try{f()}catch{rejected=true}ok(rejected)};
const raw=encodeRegistrationIntent(v);ok(encodeRegistrationIntent(decodeRegistrationIntent(raw))===raw);
for(const patch of [{schemaVersion:2},{account:"S-1-5-21-1-2-3-4294967296"},{root:"C:\\foo\\.."},{operation:v.installation},{view:32},{nextGeneration:2},{prior:{generation:1,operation:id(5),receipt:"b".repeat(64)}},{pre:row},{post:null},{payload:"x"},{inverseOf:id(9)},{extra:true}])bad(()=>encodeRegistrationIntent({...v,...patch}));
bad(()=>decodeRegistrationIntent(raw+"\n"));bad(()=>decodeRegistrationIntent(raw.replace('"view":64','"view":64,"view":64')));bad(()=>decodeRegistrationIntent(raw.replace('"schemaVersion":1','"schemaVersion":1.0')));
bad(()=>encodeRegistrationIntent({...v,post:row.map((x,i)=>i===0?["DisplayIcon","REG_DWORD","1"]:x)}));
bad(()=>encodeRegistrationIntent({...v,post:[...row,["Custom","REG_SZ","unknown"]]}));
const prior={generation:1,operation:id(3),receipt:"b".repeat(64)};
const update={...v,action:"repair",operation:id(4),prior,nextGeneration:2,pre:row};ok(decodeRegistrationIntent(encodeRegistrationIntent(update)).nextGeneration===2);
bad(()=>encodeRegistrationIntent({...update,operation:prior.operation}));
ok(decodeRegistrationIntent(encodeRegistrationIntent({...update,action:"remove",post:null})).post===null);
bad(()=>encodeRegistrationIntent({...update,action:"inverse",inverseOf:null}));
ok(decodeRegistrationIntent(encodeRegistrationIntent({...update,action:"inverse",inverseOf:prior.operation})).inverseOf===prior.operation);
for(const k of ["pending","unknown","malformed","orphan",null,undefined])ok(dormantRegistrationBarrier(k)==="park");
ok(dormantRegistrationBarrier("known-no-registration-intent")==="legacy-path-review-only");ok(dormantRegistrationBarrier("reconciled-owner-and-journal")==="review-next-effect");// Multibyte canonical boundary shared before any decoder/hash entrypoint.
const makeBoundary=()=>{
 const x=JSON.parse(JSON.stringify(update));let left=65536-utf8Bytes(JSON.stringify(x));
 for(const im of [x.pre,x.post])for(const row of im){if(row[0]==="InstallLocation")continue;
  const add=Math.min(4096-row[2].length,Math.floor(left/3));row[2]+="中".repeat(add);left-=3*add;
  if(left<3&&left>0&&row[2].length+left<=4096){row[2]+="x".repeat(left);left=0;}
 }
 if(left!==0)throw Error("boundary fixture");return x;
};
const edge=makeBoundary(),edgeRaw=encodeRegistrationIntent(edge);
ok(utf8Bytes(edgeRaw)===65536);
ok(encodeRegistrationIntent(decodeRegistrationIntent(edgeRaw))===edgeRaw);
const too=JSON.parse(JSON.stringify(edge));const cell=too.post.find(x=>x[0]!=="InstallLocation"&&x[2].length<4096);cell[2]+="x";
const tooRaw=JSON.stringify(too);
ok(utf8Bytes(tooRaw)===65537&&tooRaw.length<65536);
bad(()=>encodeRegistrationIntent(too));bad(()=>decodeRegistrationIntent(tooRaw));
// Much larger CJK repair still well below the UTF-16 length cap.
const multi=JSON.parse(JSON.stringify(update));for(const im of [multi.pre,multi.post])for(const x of im)if(x[0]!=="InstallLocation")x[2]="中".repeat(3000);
const multiRaw=JSON.stringify(multi);
ok(multiRaw.length<65536&&utf8Bytes(multiRaw)>65536);
bad(()=>encodeRegistrationIntent(multi));bad(()=>decodeRegistrationIntent(multiRaw));
const escaped=JSON.parse(JSON.stringify(v));escaped.post[0][2]='quote" slash\\ smile😀';
const er=encodeRegistrationIntent(escaped);ok(encodeRegistrationIntent(decodeRegistrationIntent(er))===er);ok(utf8Bytes(er)>er.length);
bad(()=>encodeRegistrationIntent({...v,post:v.post.map((row,i)=>i===0?[row[0],row[1],"\ud800"]:row)}));
ok(/^[0-9a-f]{64}$/.test(digestRegistrationIntent(v)));
ok(digestRegistrationIntent(v)===digestRegistrationIntent(decodeRegistrationIntent(raw)));
ok(encodeRegistrationIntent(decodeRegistrationIntentBytes(Buffer.from(raw)))===raw);
bad(()=>decodeRegistrationIntentBytes(Buffer.from([0xff])));
bad(()=>decodeRegistrationIntentBytes(Buffer.concat([Buffer.from([239,187,191]),Buffer.from(raw)])));
ok(Buffer.byteLength(edgeRaw)===65536);
ok(encodeRegistrationIntent(decodeRegistrationIntentBytes(Buffer.from(edgeRaw)))===edgeRaw);
ok(/^[0-9a-f]{64}$/.test(digestRegistrationIntent(edge)));
for(const [x,s] of [[too,tooRaw],[multi,multiRaw]]){bad(()=>digestRegistrationIntent(x));bad(()=>decodeRegistrationIntentBytes(Buffer.from(s)));}
console.log(n+' checks');
