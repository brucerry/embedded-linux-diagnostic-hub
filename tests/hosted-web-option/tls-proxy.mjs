import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';

export function tlsProxy(tls, port, webOrigin, receipts){
 return https.createServer(tls,(req,res)=>{
  if(req.headers.origin!==webOrigin||
      !/^\/api\/(health|fingerprint|connection-attempts\/cancel|sessions(?:\/[A-Za-z0-9_-]{32}(?:\/(?:clock|terminal))?)?)$/.test(req.url)||
      !['POST','GET','DELETE','OPTIONS'].includes(req.method)){
   res.writeHead(403).end();return;
  }
  const headers={};
  for(const field of ['origin','authorization','content-type','content-length','access-control-request-method','access-control-request-headers']){
   if(req.headers[field]!==undefined) headers[field]=req.headers[field];
  }
  const upstream=http.request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers,timeout:8000},result=>{
   receipts.push([req.method,req.url,result.statusCode]);
   assert.ok(receipts.length<=128,'unexpected request count');
   res.writeHead(result.statusCode,result.headers);
   result.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
 });
}
