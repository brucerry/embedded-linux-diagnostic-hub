'use strict';
const a=require('node:assert/strict');
const SECTIONS=['Connection','Commands','Timing','Review & Run'];
function browserScroll([action,payload]){
    const id='automation-guide-title', key=Symbol.for('hub-test-heading-scroll-only');
    const matches=document.querySelectorAll('#'+id);
    if(matches.length!==1)throw Error('Expected one wizard heading');
    const node=matches[0], windowState=window[key];
    if(action==='arm'){
        if(!['scroll-on','scroll-off'].includes(payload)||windowState||Object.hasOwn(node,'scrollIntoView')||typeof node.scrollIntoView!=='function'||node.tagName!=='H3'||node.tabIndex!==-1)
            throw Error('Heading scroll scope not admitted');
        const original=node.scrollIntoView;
        const state={node,original,requested:0,forwarded:0};
        const wrapped=function(options){
            if(this!==node||options?.block!=='nearest'||Object.keys(options).length!==1)throw Error('Unexpected heading scroll call');
            state.requested++;
            if(payload==='scroll-on'){state.forwarded++;return Reflect.apply(original,node,[options]);}
        };
        state.wrapped=wrapped;
        Object.defineProperty(node,'scrollIntoView',{configurable:true,value:wrapped});
        window[key]=state;
        return true;
    }
    if(!windowState||windowState.node!==node||node.scrollIntoView!==windowState.wrapped)throw Error('Heading scroll scope changed');
    if(action==='observe')return {focused:document.activeElement===node,label:node.textContent,requested:windowState.requested,forwarded:windowState.forwarded};
    if(action==='close'){
        delete node.scrollIntoView;delete window[key];
        if(node.scrollIntoView!==windowState.original||Object.hasOwn(node,'scrollIntoView'))throw Error('Heading scroll did not restore');
        return {requested:windowState.requested,forwarded:windowState.forwarded,restored:true};
    }
    throw Error('Unknown heading scroll operation');
}
module.exports={browserScroll,SECTIONS};
