'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {browserScroll}=require('./heading-scroll.cjs');
for(const mode of ['scroll-on','scroll-off'])t('only the heading instance is instrumented and restored: '+mode,()=>{
 let forwards=0;
 const proto={scrollIntoView(options){a.equal(options.block,'nearest');forwards++}};
 const heading=Object.assign(Object.create(proto),{tagName:'H3',tabIndex:-1,textContent:'Review & Run'});
 const other=Object.create(proto);
 global.document={activeElement:heading,querySelectorAll:x=>{a.equal(x,'#automation-guide-title');return [heading]}};
 global.window={};
 try{
  a.equal(browserScroll(['arm',mode]),true);
  a.equal(other.scrollIntoView,proto.scrollIntoView);
  a.throws(()=>browserScroll(['arm',mode]),/scope/);
  a.throws(()=>heading.scrollIntoView({block:'start'}),/Unexpected/);
  heading.scrollIntoView({block:'nearest'});
  const expected=mode==='scroll-on'?1:0;
  a.equal(forwards,expected);
  a.deepEqual(browserScroll(['observe']),{focused:true,label:'Review & Run',requested:1,forwarded:expected});
  a.deepEqual(browserScroll(['close']),{requested:1,forwarded:expected,restored:true});
  a.equal(heading.scrollIntoView,proto.scrollIntoView);
 }finally{delete global.document;delete global.window;}
});
