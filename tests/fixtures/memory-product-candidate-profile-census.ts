import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Logical bytes from a private live Chromium profile. Never follow links. Diagnostic only. */
export async function candidateProfileCensus(root:string) {
    assert.ok(path.isAbsolute(root));
    assert.equal(await fs.realpath(root), root,'Profile root must be physical.');
    const initial=await fs.lstat(root);
    assert.ok(initial.isDirectory()&&!initial.isSymbolicLink()&&initial.uid===process.getuid!());
    const metadata:{relative:string;kind:'symlink'|'socket';bytes:number}[]=[];
    let fileBytes=0,regularFiles=0,metadataBytes=0;
    async function walk(dir:string) {
        assert.equal(await fs.realpath(dir),dir,'Profile directory changed identity.');
        for(const entry of await fs.readdir(dir,{withFileTypes:true})){
            const file=path.join(dir,entry.name);
            const st=await fs.lstat(file);
            assert.ok(st.uid===initial.uid,'Foreign-owned entry inside private profile.');
            assert.ok(Number.isSafeInteger(st.size)&&st.size>=0);
            if(st.isSymbolicLink()||st.isSocket()){
                // Do not resolve/inspect the target. Report only link/socket metadata, not bytes outside profile.
                metadata.push({relative:path.relative(root,file),kind:st.isSymbolicLink()?'symlink':'socket',bytes:st.size});
                metadataBytes+=st.size;
            }else if(st.isDirectory()){
                assert.ok(entry.isDirectory(),'Directory entry changed during census.');
                await walk(file);
            }else{
                assert.ok(st.isFile()&&entry.isFile(),'Unassessed private profile entry kind.');
                assert.equal(st.nlink,1,'Hard-linked profile data cannot be counted as unique.');
                fileBytes+=st.size;
                regularFiles++;
            }
            assert.ok(Number.isSafeInteger(fileBytes+metadataBytes));
        }
    }
    await walk(root);
    const after=await fs.lstat(root);
    assert.deepEqual([after.dev,after.ino,after.uid],[initial.dev,initial.ino,initial.uid]);
    return {fileBytes,regularFiles,metadataBytes,metadata,logicalBytes:fileBytes+metadataBytes,
        scope:'private diagnostic lstat census; external link targets excluded; not measured acceptance' as const};
}
