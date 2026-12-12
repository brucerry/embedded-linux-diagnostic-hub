import {createHash} from 'node:crypto';
const pins=[
 ['src/features/automation/capture/ssh-stream-client.ts','9608ff1c0c9c7c04eb1ee46287762bfeb8487a75184274976626a158d9f3d56f','SshStreamClient','ssh-stream-client'],
 ['backend/ssh/stream-host.ts','9fe08705a016a4116bba6c134d9d0a6d2cb2d947a67370313f84e0b22f4ef543','SshStreamHost','ssh-stream-host'],
];
export function observe(source,path) {
 const pin=pins.find(([p])=>path.endsWith('/'+p));
 if(!pin) return null;
 const [,sha,name,label]=pin;
 if(createHash('sha256').update(source).digest('hex')!==sha) throw Error('Unexpected frozen SSH preimage');
 const anchor='export class '+name+' {';
 if(source.split(anchor).length!==2) throw Error('Ambiguous frozen SSH class');
 const added=anchor+"\n private readonly __qualificationProbe = __trackProduct('"+label+"', this);";
 const body=source.replace(anchor,added);
 if(body.replace(added,anchor)!==source) throw Error('Product body changed');
 return {contents:"import {trackProduct as __trackProduct} from '/tests/fixtures/memory-product-registry';\n"+body,loader:'ts'};
}
