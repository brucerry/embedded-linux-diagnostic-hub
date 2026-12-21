import assert from 'node:assert/strict';
import type { CaptureRepository } from '../../shared/capture-store';
import { witnessNativeCatalog } from './native-aggregate-catalog-witness';

export async function measureNativeObserverCost(
    store: Pick<CaptureRepository,'page'>, assertIdle: () => void,
) {
    const pairs: Array<{ control:number; observed:number }> = [];
    let identity: string | undefined;
    async function control() {
        assertIdle();
        assert.equal((await store.page(0,10)).records.length,10);
        assertIdle();
    }
    async function observed() {
        await control();
        const first = await witnessNativeCatalog(store), second = await witnessNativeCatalog(store);
        assert.deepEqual(first, second);
        assert.deepEqual([first.rows,first.pages],[25,3]);
        identity ??= first.sha256;
        assert.equal(first.sha256,identity);
        assertIdle();
    }
    async function time(fn:() => Promise<void>) {
        const start = performance.now();
        await fn();
        return performance.now()-start;
    }
    for (let i=0; i<6; i++) { await control(); await observed(); }
    for (let i=0; i<32; i++) {
        let short:number, long:number;
        if (i%2) { long=await time(observed); short=await time(control); }
        else { short=await time(control); long=await time(observed); }
        pairs.push({control:short, observed:long});
    }
    const stats = (values: number[]) => {
        assert.ok(values.every(Number.isFinite));
        const sorted = [...values].sort((a,b)=>a-b);
        const p = (q: number) => Math.round(sorted[Math.ceil(q*sorted.length)-1]*1000)/1000;
        return {p50:p(.5),p95:p(.95)};
    };
    return Object.freeze({
        scope:'hosted-electron-native-catalog-readback-ms', qualified:false,
        pairs:pairs.length, rows:25, pages:3,
        control:stats(pairs.map(r=>r.control)),
        observed:stats(pairs.map(r=>r.observed)),
        extra:stats(pairs.map(r=>r.observed-r.control)),
    });
}
