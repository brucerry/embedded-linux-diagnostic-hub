import {ordinaryTimingPlan} from './ordinary-workload-timing.mjs';
export const composedQuotaPlan=Object.freeze(ordinaryTimingPlan.slice(0,2).map(
    input=>Object.freeze({...input,payloadBytes:262144}),
));
