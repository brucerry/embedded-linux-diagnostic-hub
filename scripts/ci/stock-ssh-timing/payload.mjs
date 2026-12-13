import { createHash } from 'node:crypto';
export const FRAME = 16 * 1024;
export const COUNT = 2112;
export const BYTES = COUNT * FRAME;
export const NEEDLE = 'HUB_STOCK_TIMING_TAIL_449BDB0';
export const COMMAND = 'hub-stock-timing-33m';
export function frame(i) {
  if (!Number.isInteger(i) || i < 0 || i >= COUNT) throw new RangeError('frame ordinal');
  const value = Buffer.alloc(FRAME, 65 + i % 26);
  value[FRAME-1] = 10;
  if (i === COUNT - 1) value.write(NEEDLE, FRAME - NEEDLE.length - 1, 'ascii');
  return value;
}
export function fixtureIdentity() {
  const h=createHash('sha256');
  for(let i=0;i<COUNT;i++) h.update(frame(i));
  return {frames:COUNT,bytes:BYTES,sha256:h.digest('hex'),needle:NEEDLE};
}
