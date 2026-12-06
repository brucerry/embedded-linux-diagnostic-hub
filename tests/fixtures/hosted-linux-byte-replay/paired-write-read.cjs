module.exports = async ({MiB, crc32, lastCrc32, tail = "", fixedAt})=>{
                const api = window.diagnosticHub.captureStorage;
                const call = async (value) => {
                    const reply = await api(value);
                    if (!reply.ok) throw Error(value.op + ': ' + reply.error.message);
                    return reply.value;
                };
                if (MiB!==33 || fixedAt!=='2026-12-07T00:00:00.000Z') throw Error('unexpected paired workload');
                const time = fixedAt;
                const bytes = new Uint8Array(16128).fill(65);
                const total = MiB * 1024 * 1024;
                const cycleStart = performance.now();
                const {id} = await call({op:'begin',header:{
                    transport:'serial',receiveTimeSource:'local-client',runId:'size-fixture',
                    stepId:'size-' + MiB,name:'Owned storage fixture',command:'fixture-only',startedAt:time,
                }});
                const writeStart = performance.now();
                const count = Math.ceil(total / bytes.length);
                if(tail && (MiB!==33 || tail!=='rawtail33mibmarker'))throw Error('Unexpected tail fixture');
                const length = j => Math.min(bytes.length,total-j*bytes.length);
                const final=bytes.slice(0,length(count-1));
                final.set(new TextEncoder().encode(tail),final.length-tail.length);
                const body=j=>j===count-1?final:bytes;
                const crc=j=>j===count-1?lastCrc32:crc32;
                for(let i = 0; i < count; i += 4) {
                    const frames = [];
                    for(let j=i; j<Math.min(i+4,count); j++) frames.push({
                        bytes:body(j),crc32:crc(j),observation:j,offset:0,totalBytes:length(j),
                        stream:'serial',receivedAt:time
                    });
                    await call({op:'append',id,frames});
                }
                const writeMs = performance.now() - writeStart;
                const sealStart=performance.now();
                const row = await call({op:'seal',id,observedBytes:total,reason:'fixture complete'});
                if(row.committedBytes !== total || row.committedFrames !== count || row.state !== 'complete') throw Error('seal count differs');
                const sealMs=performance.now()-sealStart;
                const readStart = performance.now();
                const {handle} = await call({op:'read',id});
                let n=0, seen=0, completed=false;
                try {
                for(let i=0;i<count+2;i++){
                    const reply=await call({op:'pull',handle});
                    for(const ev of reply.events) {
                        if(ev.type==='metadata'){ if(ev.capture.id!==id)throw Error('wrong capture'); }
                        else {
                            const f = ev.frame;
                            if(f.crc32!==crc(n) || f.observation!==n || f.bytes.length!==length(n) || !f.bytes.every((v,j)=>v===body(n)[j]))
                                throw Error('retained frame differs');
                            n++; seen+=f.bytes.length;
                        }
                    }
                    if(reply.done){completed=true;break;}
                }
                if(!completed || seen!==total || n!==count)throw Error('read end or count differs');
                } finally { await call({op:'return',handle}); }
                const readMs=performance.now()-readStart;
                return {id,bytes:seen,frames:n,batches:Math.ceil(count/4),writeMs:Math.round(writeMs),sealMs:Math.round(sealMs),readMs:Math.round(readMs),cycleMs:Math.round(performance.now()-cycleStart),physicalSerialQualified:false,fullMemoryQualification:false};
            };
