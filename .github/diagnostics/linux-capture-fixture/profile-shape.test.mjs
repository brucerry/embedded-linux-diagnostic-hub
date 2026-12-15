import test from 'node:test';
import assert from 'node:assert/strict';
import {shape} from './profile-shape.mjs';
const p='/tmp/private-profile', exact='--user-data-dir='+p;
for(const [name,argv] of Object.entries({missing:['x','--debug'],exact:['x',exact],split_exact:['x','--user-data-dir',p],split_other:['--user-data-dir','sensitive-path'],different:['--user-data-dir=sensitive-path'],lookalike:['--user-data-directory=sensitive-path'],duplicated_exact:[exact,exact],multiple_mixed:[exact,'--user-data-dir=sensitive-path']}))
 test(name,()=>assert.equal(shape(argv,p),name));
