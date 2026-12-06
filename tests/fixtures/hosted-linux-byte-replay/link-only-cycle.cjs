'use strict';
async function linkOnlyCycle({connect,drop,disconnect,generation,verifyPeer,catalog,reset,identity},prior) {
  const requireTrue=(v,m)=>{if(v!==true)throw Error(m);};
  const checkGen=(g,m)=>{if(typeof g!=="string"||g.length<1||g.length>128)throw Error(m);};
  if(await generation()!=="")throw Error("preexisting connection");
  const owners=await identity();
  if(!owners||typeof owners.main!=="string"||typeof owners.renderer!=="string"||owners.main===owners.renderer||!Number.isSafeInteger(owners.mainNavigation)||owners.mainNavigation!==0)throw Error("invalid primary identities");
  const checkOwners=async()=>{
    const x=await identity();
    if(!x||x.main!==owners.main||x.renderer!==owners.renderer||x.mainNavigation!==owners.mainNavigation)
      throw Error("primary owner changed");
  };
  const checkCatalog=async()=>{
    const x=await catalog();
    if(x?.ok!==true||x.next!==null||!Array.isArray(x.records)||x.records.length!==0)
      throw Error("capture control is not empty");
  };
  const verify=async(name)=>requireTrue(await verifyPeer(name),"peer evidence "+name);
  await checkCatalog();await verify("before");
  await connect();const first=await generation();checkGen(first,"first generation");
  if(prior?.includes(first))throw Error("stale first generation");
  await checkOwners();await verify("first-ready");
  await drop();if(await generation()!=="")throw Error("transport retained after loss");
  await checkOwners();await verify("loss-retired");
  await connect();const second=await generation();checkGen(second,"second generation");
  if(second===first||prior?.includes(second))throw Error("stale second generation");
  await checkOwners();await verify("second-ready");
  await disconnect();if(await generation()!=="")throw Error("transport retained after disconnect");
  await checkOwners();await verify("disconnect-retired");
  await checkCatalog();await reset();
  return {retired:true,captureReadback:false,ownedRecordsCleared:false,captureCatalogEmpty:true,
    transportLossObserved:true,distinctGenerations:true,generations:[first,second]};
}
module.exports={linkOnlyCycle};
