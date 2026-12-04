import test from 'node:test';
import assert from 'node:assert/strict';
import {admitRemoveCopy} from './remove-lineage.mjs';
const expected = {root:'C:\\Users\\hubci\\Hub-CI-owned-0123\\App',temp:'C:\\Users\\hubci\\Hub-Temp-0123',sid:'S-1-5-21-1-2-3-1001',sha256:'b'.repeat(64)};
const launcher = {pid:99,born:'134000000000000000',exited:'134000000000001000',exitCode:0,image:expected.root+'\\Uninstall Diagnostic Hub.exe',sid:expected.sid,sha256:expected.sha256,standardToken:true,retainedHandle:true};
const image = expected.temp+'\\~nsu.tmp\\Un_A.exe';
const child = {pid:100,parentPid:99,born:'134000000000000700',image,commandLine:'"'+image+'"  /ROOT="'+expected.root+'" _?='+expected.root+'\\',sid:expected.sid,sha256:expected.sha256,standardToken:true,recheckedHandle:true,privateNonReparsePath:true};
test('source-shaped handoff with a retained exited launcher is admitted',()=>assert.equal(admitRemoveCopy(expected,launcher,child),true));
for(const [label,e,p,c] of [
 ['foreign account',{}, {}, {sid:'S-1-5-21-1-2-3-1002'}],
 ['wrong parent',{}, {}, {parentPid:98}],
 ['same pid',{}, {}, {pid:99}],
 ['child too old',{}, {}, {born:launcher.born}],
 ['child too new',{}, {}, {born:'134000000000002000'}],
 ['nonzero launcher exit',{}, {exitCode:2}, {}],
 ['lost launch handle',{}, {retainedHandle:false}, {}],
 ['wrong launcher image',{}, {image:image}, {}],
 ['rehash mismatch',{}, {}, {sha256:'c'.repeat(64)}],
 ['no child recheck',{}, {}, {recheckedHandle:false}],
 ['alias',{}, {}, {privateNonReparsePath:false}],
 ['wrong temp location',{}, {}, {image:image.replace('hubci','hubci2')}],
 ['wrong temporary filename',{}, {}, {image:image.replace('Un_A','Un_ABC')}],
 ['elevated copy',{}, {}, {standardToken:false}],
 ['wrong root',{}, {}, {commandLine:child.commandLine.replace('App','Other')}],
 ['silent flag',{}, {}, {commandLine:child.commandLine.replace('/ROOT=','/S /ROOT=')}],
 ['NCRC flag',{}, {}, {commandLine:child.commandLine.replace('/ROOT=','/NCRC /ROOT=')}],
 ['absent NSIS root',{}, {}, {commandLine:child.commandLine.split(' _?=')[0]}],
 ['path traversal',{temp:expected.temp+'\\..'}, {}, {}],
 ['trailing newline',{}, {}, {commandLine:child.commandLine+'\n'}],
]) test('refuses '+label,()=>assert.equal(admitRemoveCopy({...expected,...e},{...launcher,...p},{...child,...c}),false));
