var HubOwnedSerialFixture = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var stdin_exports = {};
  __export(stdin_exports, {
    installProductSerial: () => installProductSerial
  });
  function installProductSerial() {
    let mode = { bytes: 32, chunkBytes: 16384, delayMs: 0, prompt: "qualification# " };
    let generation = 0, opens = 0, closes = 0, sent = 0, writes = 0, produced = 0, pumping = false, demand = false;
    let controller;
    let readerActive = false, writerActive = false, cancelled = false;
    let remaining = 0, promptPending = false;
    let openRelease, writeRelease;
    let pumpTask;
    const ms=()=>performance.now();
    let timing={chunks:0,first:-1,last:-1,timer:0,enqueue:0,gap:0};
    const receiveTimings=[], producerGaps=[], admissionTimings=[];
    let timingOverflow=false;
    const events = [];
    let ordinal = 0;
    const event = (name, bytes = 0) => {
      events.push({ ordinal: ++ordinal, event: name, bytes });
      if (events.length > 64) events.shift();
    };
    const pump = () => {
      if (pumping || !demand || !controller || cancelled || mode.stall || !remaining && (!promptPending || mode.holdPrompt))
        return;
      const current = generation;
      const eligible=ms();
      pumping = true;
      pumpTask = (async () => {
        if (mode.delayMs)
          await new Promise((resolve) => setTimeout(resolve, mode.delayMs));
        if (current !== generation || cancelled) return;
        const awake=ms();
        let bytes;
        if (remaining) {
          const offset = mode.bytes - remaining;
          bytes = new Uint8Array(Math.min(remaining, mode.chunkBytes)).fill(120);
          if (mode.tail) {
            const tail = new TextEncoder().encode(mode.tail), start = mode.bytes - tail.length;
            for (let index = Math.max(0, start - offset); index < bytes.length; index++)
              bytes[index] = tail[offset + index - start];
          }
          remaining -= bytes.length;
        } else {
          bytes = new TextEncoder().encode("\r\n" + mode.prompt);
          promptPending = false;
        }
        demand = false;
        produced += bytes.length;
        controller.enqueue(bytes);
        const enqueued=ms();
        if(timing.chunks===0)timing.first=eligible;
        if(timing.last>=0){
          timing.gap+=eligible-timing.last;
          if(producerGaps.length<4096)producerGaps.push([timing.chunks,timing.last,eligible]);
          else timingOverflow=true;
        }
        timing.chunks++;
        timing.timer+=awake-eligible;
        timing.enqueue+=enqueued-awake;
        timing.last=enqueued;
      })().finally(() => {
        pumping = false;
        pumpTask = void 0;
        if (demand) pump();
      });
    };
    const port = {
      readable: null,
      writable: null,
      __hubOwnedSerialRecordAdmission(sample) {
        if(admissionTimings.length===4096){timingOverflow=true;return;}
        admissionTimings.push([admissionTimings.length,sample.bytes,sample.elapsedMs,
          sample.batchGateMs,sample.batchGateCount]);
      },
      __hubOwnedSerialRecordRead(length, start, stored, delivered) {
        if(receiveTimings.length===4096){timingOverflow=true;return;}
        receiveTimings.push([receiveTimings.length,start,stored,delivered,length]);
      },
      getInfo: () => ({ usbVendorId: 43981, usbProductId: 1536 }),
      async open() {
        event("open-start");
        opens++;
        if (mode.holdOpen)
          await new Promise((resolve) => {
            openRelease = resolve;
          });
        cancelled = false;
        generation++;
        remaining = 0;
        promptPending = false;
        demand = false;
        const input = new ReadableStream(
          {
            start(value) {
              controller = value;
            },
            pull() {
              demand = true;
              pump();
            },
            async cancel() {
              cancelled = true;
              generation++;
              remaining = 0;
              promptPending = false;
              await pumpTask;
              event("read-cancel");
            }
          },
          { highWaterMark: 0 }
        );
        const getReader = input.getReader.bind(input);
        Object.defineProperty(input, "getReader", {
          value: () => {
            if (readerActive) throw Error("Fixture duplicate reader.");
            readerActive = true;
            const reader = getReader();
            const release = reader.releaseLock.bind(reader);
            reader.releaseLock = () => {
              release();
              readerActive = false;
              event("reader-release");
            };
            return reader;
          }
        });
        const output = new WritableStream({
          async write(bytes) {
            writes++;
            event("write-start", bytes.length);
            sent += bytes.length;
            if (mode.holdWrite)
              await new Promise((resolve) => {
                writeRelease = resolve;
              });
            if (remaining || promptPending)
              throw Error("Fixture command overlapped undrained output.");
            remaining = mode.bytes;
            promptPending = true;
            event("write-ack", bytes.length);
            pump();
          }
        });
        const getWriter = output.getWriter.bind(output);
        Object.defineProperty(output, "getWriter", {
          value: () => {
            if (writerActive) throw Error("Fixture duplicate writer.");
            writerActive = true;
            const writer = getWriter();
            const release = writer.releaseLock.bind(writer);
            writer.releaseLock = () => {
              release();
              writerActive = false;
              event("writer-release");
            };
            return writer;
          }
        });
        this.readable = input;
        this.writable = output;
        event("open-ack");
      },
      async close() {
        if (readerActive || writerActive || openRelease || writeRelease)
          throw Error("Fixture port closed before actual stream ownership ended.");
        cancelled = true;
        generation++;
        await pumpTask;
        if (pumping) throw Error("Fixture producer did not join at close.");
        event("producer-close", remaining);
        remaining = 0;
        promptPending = false;
        demand = false;
        closes++;
        this.readable = null;
        this.writable = null;
        controller = void 0;
        event("close-ack");
      }
    };
    const api = Object.assign(new EventTarget(), {
      async getPorts() {
        return [port];
      },
      async requestPort() {
        return port;
      }
    });
    Object.defineProperty(navigator, "serial", { value: api, configurable: true });
    return {
      port,
      configure(next) {
        if (remaining || promptPending || pumping)
          throw Error("Finish current fixture response before reconfiguration.");
        mode = { ...mode, ...next };
        if (!Number.isSafeInteger(mode.bytes) || mode.bytes < 0 || mode.bytes > 64 * 1024 ** 2 || !Number.isSafeInteger(mode.chunkBytes) || mode.chunkBytes < 1 || mode.chunkBytes > 16384 || !Number.isFinite(mode.delayMs) || mode.delayMs < 0 || mode.delayMs > 1e3)
          throw Error("Invalid bounded Serial fixture response.");
        if (mode.tail !== void 0 && (typeof mode.tail !== "string" || new TextEncoder().encode(mode.tail).length > Math.min(256, mode.bytes)))
          throw Error("Invalid bounded Serial fixture tail.");
      },
      releaseOpen() {
        const release = openRelease;
        openRelease = void 0;
        if (!release) throw Error("No held fixture open.");
        release();
      },
      releaseWrite() {
        const release = writeRelease;
        writeRelease = void 0;
        if (!release) throw Error("No held fixture write.");
        release();
      },
      releaseOutput() {
        mode.stall = false;
        mode.holdPrompt = false;
        pump();
        event("output-release");
      },
      unplug() {
        cancelled = true;
        generation++;
        controller?.error(Error("Synthetic local adapter removed."));
        const e = new Event("disconnect");
        Object.defineProperty(e, "port", { value: port });
        api.dispatchEvent(e);
        event("unplug");
      },
      snapshot() {
        return {
          opens,
          closes,
          producerTiming:{chunks:timing.chunks,spanMs:timing.last<0?0:timing.last-timing.first,
                delayMs:timing.timer,enqueueMs:timing.enqueue,betweenPumpsMs:timing.gap},
          intervalEvidence: { producerGaps: [...producerGaps], receiveTimings: [...receiveTimings], admissionTimings: [...admissionTimings], timingOverflow },
          sent,
          writes,
          generation,
          stalled: mode.stall === true,
          promptHeld: mode.holdPrompt === true && remaining === 0 && promptPending,
          produced,
          readerActive,
          writerActive,
          pumping,
          remaining,
          promptPending,
          heldOpen: Boolean(openRelease),
          heldWrite: Boolean(writeRelease),
          events: [...events]
        };
      }
    };
  }
  return __toCommonJS(stdin_exports);
})();
