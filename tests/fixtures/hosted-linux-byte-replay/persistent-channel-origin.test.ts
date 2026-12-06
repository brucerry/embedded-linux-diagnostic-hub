import a from 'node:assert/strict';
import test from 'node:test';
import {DEVICE_CLOCK_COMMAND} from './shared/diagnostics/device-clock';
import {channelOrigin} from './persistent-channel-origin';
const cmd='hub-fixture-rearm-new', open={type:'exec-open',channel:1}, exec=(command:string)=>({type:'exec-command',channel:1,command}), close={type:'channel-close',channel:1};
test('distinguishes held capture, header clock, background exec and shell from a closed capture',()=>{
    a.equal(channelOrigin([open,exec(cmd)],1,cmd),'peer-channel-capture');
    a.equal(channelOrigin([open,exec('export LC_ALL=C; '+DEVICE_CLOCK_COMMAND)],1,cmd),'peer-channel-clock');
    a.equal(channelOrigin([open,exec('native-inventory')],1,cmd),'peer-channel-ancillary');
    a.equal(channelOrigin([open,exec(cmd),close,{type:'shell-open',channel:2}],1,cmd),'peer-channel-shell');
    a.equal(channelOrigin([open],1,cmd),'peer-channel-unknown');
    a.equal(channelOrigin([open,exec(cmd),{type:'shell-open',channel:2}],2,cmd),'peer-channel-mixed');
    a.equal(channelOrigin([open,exec(cmd),close],1,cmd),'peer-channel-invalid');
    a.equal(channelOrigin([exec(cmd)],1,cmd),'peer-channel-invalid');
    a.equal(channelOrigin([{...open,channel:0}],1,cmd),'peer-channel-invalid');
});

import {expectedUiChannels} from './persistent-channel-origin';
test('accepts only one prewarmed uninvolved shell, with exact capture retirement and final shell closure',()=>{
    const shell={type:'shell-open',channel:2};
    const run=[shell,open,exec(cmd),close];
    a.equal(expectedUiChannels([shell],1,cmd,false),true);
    a.equal(expectedUiChannels(run,1,cmd,false),true);
    a.equal(expectedUiChannels([shell,open,exec(cmd)],2,cmd,false),false);
    a.equal(expectedUiChannels([shell,open,exec(cmd)],1,cmd,false),false);
    a.equal(expectedUiChannels([...run,{type:'shell-input',channel:2}],1,cmd,false),false);
    a.equal(expectedUiChannels([...run,{type:'shell-open',channel:3}],2,cmd,false),false);
    a.equal(expectedUiChannels([...run,{type:'channel-close',channel:2},{type:'shell-open',channel:3}],1,cmd,false),false);
    a.equal(expectedUiChannels(run,0,cmd,true),false);
    a.equal(expectedUiChannels([...run,{type:'channel-close',channel:2}],0,cmd,true),true);
});

test('matches all 182 unique closed capture channels without losing the one warm shell',()=>{
    const shell={type:'shell-open',channel:1000};
    const events=[shell,...Array.from({length:182},(_,i)=>[
        {type:'exec-open',channel:i+1},
        {type:'exec-command',channel:i+1,command:cmd},
        {type:'channel-close',channel:i+1},
    ]).flat()];
    a.equal(expectedUiChannels(events,1,cmd,false),true);
    a.equal(expectedUiChannels([...events,{type:'channel-close',channel:1000}],0,cmd,true),true);
    a.equal(expectedUiChannels(events.slice(0,-1),1,cmd,false),false);
    a.equal(expectedUiChannels([...events,{type:'channel-close',channel:182}],1,cmd,false),false);
});
