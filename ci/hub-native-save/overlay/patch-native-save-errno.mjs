import {createHash} from 'node:crypto';
const expected='6e96a463141882f7f292a72352b80ddcb5be64d64915a98c1fef482903097721';
export function patchNativeSaveErrno(source) {
    if(createHash('sha256').update(source).digest('hex')!==expected)
        throw Error('unexpected native Save source bytes');
    const start=source.indexOf('export async function saveCaptureExport(');
    const needle='    } catch (error) {\n        throw storageError(error);';
    const first=source.indexOf(needle,start);
    if(start<0||first<0||source.indexOf(needle,first+needle.length)>=0||
       !source.slice(first).includes('if (created && !committed)'))
        throw Error('unexpected native Save error boundary');
    const wrapped=`    } catch (error) {
        try {
            const value = error as NodeJS.ErrnoException;
            if (created && !committed && value?.code === 'ENOSPC' && value.syscall === 'write') {
                (globalThis as any).__memoryNativeSaveErrno?.({
                    code:'ENOSPC', syscall:'write', temporary, destination,
                    pid:process.pid, tick:process.hrtime.bigint().toString()
                });
            }
        } catch { /* A private observer cannot alter the original error or cleanup. */ }
        throw storageError(error);`;
    return source.slice(0,first)+wrapped+source.slice(first+needle.length);
}
