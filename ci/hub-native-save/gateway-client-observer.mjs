import {createHash} from 'node:crypto';
export function observe(source, path){
 if(!path.endsWith('/src/services/GatewayClient.ts')) return null;
 if(createHash('sha256').update(source).digest('hex')!=='2a6afabb730af05aa94d0c360735ca69deb0954f4f14976e29d41de380762351') throw Error('Frozen GatewayClient preimage changed');
 const marker='export class GatewayClient implements TerminalTransport {';
 const start='        void (async () => {', end='        })();\n        return ready;';
 const before=[marker,start,end], after=[marker+"\n private readonly __qualificationProbe = __trackProduct('gateway', this);","        void __trackProductTask(this, 'httpReader', (async () => {",'        })());\n        return ready;'];
 for(const a of before) if(source.split(a).length!==2) throw Error('Ambiguous GatewayClient boundary');
 const body=before.reduce((s,a,i)=>s.replace(a,after[i]),source);
 if(after.reduce((s,a,i)=>s.replace(a,before[i]),body)!==source) throw Error('Product body changed');
 return {contents:"import {trackProduct as __trackProduct, trackProductTask as __trackProductTask} from '/tests/fixtures/memory-product-registry';\n"+body,loader:'ts'};
}
