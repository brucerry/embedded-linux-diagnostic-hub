module.exports = async ({MiB, crc32})=>{
                const api = window.diagnosticHub.captureStorage;
                const call = async (value) => {
                    const reply = await api(value);
                    if (!reply.ok) throw Error(value.op + ': ' + reply.error.message);
                    return reply.value;
                };
                const time = new Date().toISOString();
                const bytes = new Uint8Array(16384).fill(65);
                const total = MiB * 1024 * 1024;
                const {id} = await call({op:'begin',header:{
                    transport:'serial',receiveTimeSource:'local-client',runId:'size-fixture',
                    stepId:'size-' + MiB,name:'Owned storage fixture',command:'fixture-only',startedAt:time,
                }});
                await window.__reportCapturePhase('append_begin');
                const writeStart = performance.now();
                const count = total / bytes.length;
                for(let i = 0; i < count; i += 3) {
                    const frames = [];
                    for(let j=i; j<Math.min(i+3,count); j++) frames.push({
                        bytes,crc32,observation:j,offset:0,totalBytes:bytes.length,
                        stream:'serial',receivedAt:time
                    });
                    await call({op:'append',id,frames});
                }
                await window.__reportCapturePhase('append_end');
                const writeMs = performance.now() - writeStart;
                await window.__reportCapturePhase('seal_begin');
                const row = await call({op:'seal',id,observedBytes:total,reason:'fixture complete'});
                if(row.committedBytes !== total || row.committedFrames !== count || row.state !== 'complete') throw Error('seal count differs');
                await window.__reportCapturePhase('seal_end');
                const readStart = performance.now();
                await window.__reportCapturePhase('replay_begin');
                const {handle} = await call({op:'read',id});
                let n=0, seen=0;
                for(let i=0;i<count+2;i++){
                    const reply=await call({op:'pull',handle});
                    for(const ev of reply.events) {
                        if(ev.type==='metadata'){ if(ev.capture.id!==id)throw Error('wrong capture'); }
                        else {
                            const f = ev.frame;
                            if(f.crc32!==crc32 || f.observation!==n || f.bytes.length!==bytes.length || !f.bytes.every((v)=>v===65))
                                throw Error('retained frame differs');
                            n++; seen+=f.bytes.length;
                        }
                    }
                    if(reply.done)break;
                }
                const readMs=performance.now()-readStart;
                if(seen!==total || n!==count)throw Error('read count differs');
                await call({op:'return',handle});
                await window.__reportCapturePhase('replay_end');
                return {bytes:seen,frames:n,writeMs:Math.round(writeMs),readMs:Math.round(readMs)};
            };
