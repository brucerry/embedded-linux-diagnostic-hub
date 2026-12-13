import assert from 'node:assert/strict';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
export function inputCategory(filename, uid, maximum, io = {lstatSync,realpathSync}) {
    try {
        const stat=io.lstatSync(filename);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1) return 'type';
        if (!stat.size || stat.size>maximum) return 'size';
        if (stat.uid!==0 && stat.uid!==uid) return 'owner';
        if ((stat.mode&0o7022)!==0) return 'mode';
        return io.realpathSync(filename)===filename?'accepted':'canonical';
    } catch(error) { return error.code==='ENOENT'?'missing':'unavailable'; }
}
export function safeBuildFailure(error) {
    const allowed=new Set(['LINUX_NATIVE_BUILD_PLATFORM','LINUX_NATIVE_BUILD_USER','LINUX_NATIVE_BUILD_OUTPUT','LINUX_NATIVE_BUILD_PARENT','LINUX_NATIVE_BUILD_INPUT','LINUX_NATIVE_BUILD_INPUT_CHANGED','LINUX_NATIVE_BUILD_READ','LINUX_NATIVE_BUILD_OUTPUT_CHANGED','LINUX_NATIVE_BUILD_COMPILER_FAILED']);
    if(allowed.has(error?.message))return error.message;
    if(['ENOENT','EACCES','EPERM','EEXIST','ENOSPC','ELOOP'].includes(error?.code))return error.code;
    return 'unclassified';
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
    const [root]=process.argv.slice(2);
    assert.ok(path.isAbsolute(root)&&realpathSync(root)===root);
    const out=path.join(root,'dist-linux-native');
    const h=path.resolve(path.dirname(process.execPath),'../include/node');
    const uid=process.getuid();
    const { linuxNativeBuildAncestorCategory }=await import(pathToFileURL(path.join(root,'scripts/lib/linux-native-build-ancestors.mjs')));
    const { buildLinuxNative }=await import(pathToFileURL(path.join(root,'scripts/build-linux-native.mjs')));
    function parents(p) {
        try{return linuxNativeBuildAncestorCategory(p,uid);}
        catch(error){return error.code==='ENOENT'?'missing':'unavailable';}
    }
    const files={
        nativeSource:inputCategory(path.join(root,'native/linux-rename-noreplace/rename-noreplace.c'),uid,1024**2),
        binding:inputCategory(path.join(root,'native/linux-rename-noreplace/binding.gyp'),uid,65536)
    };
    for(const name of ['node_api.h','node_api_types.h','js_native_api.h','js_native_api_types.h'])
        files[name]=inputCategory(path.join(h,name),uid,1024**2);
    const report={outputParent:parents(root),headersParent:parents(h),files};
    console.log('native-build-preflight '+JSON.stringify(report));
    if(report.outputParent!=='accepted'||report.headersParent!=='accepted'||Object.values(files).some(x=>x!=='accepted'))process.exitCode=1;
    else try{
        await buildLinuxNative(out);
        console.log('native-build-controller-result accepted');
    }catch(error){
        console.log('native-build-controller-result '+safeBuildFailure(error));
        process.exitCode=1;
    }
}
