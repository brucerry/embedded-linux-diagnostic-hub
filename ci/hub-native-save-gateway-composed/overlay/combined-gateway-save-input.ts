import {scheduledCatalog} from './memory-product-aggregate-contract';

export function combinedSaveInput(ordinal: number) {
    const catalogMode = ordinal % 2 === 0 ? 'constant' as const : 'growing' as const;
    scheduledCatalog(ordinal, catalogMode);
    return {phase:'warmup' as const,ordinal,payloadBytes:262144,catalogMode};
}
