import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEffectiveProfile} from './profile-binding.mjs';
const profile='/tmp/exact-test/profile',pid=901,sample={pid,profile},ident={dev:1n,ino:11n};
const check=(change={})=>validateEffectiveProfile({pid,profile,sample,argv:['app'],before:ident,after:ident,...change});
test('verified effective profile admits no proc arg or exact argument',()=>{check();check({argv:['app','--user-data-dir='+profile]});});
test('fails on absent, other profile, or PID mismatch',()=>{assert.throws(()=>check({sample:null}));assert.throws(()=>check({sample:{pid,profile:'/tmp/other'}}));assert.throws(()=>check({sample:{pid:902,profile}}));});
test('fails on different or conflicting argv',()=>{for(const argv of [['--user-data-dir=/tmp/other'],['--user-data-dir='+profile,'--user-data-dir='+profile],['--user-data-dir',profile]])assert.throws(()=>check({argv}));});
test('fails if directory was replaced',()=>assert.throws(()=>check({after:{dev:1n,ino:12n}})));
