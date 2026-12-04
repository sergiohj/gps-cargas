const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {CloudStore}=require("../cloud-store.js");
const source=fs.readFileSync("cloud-ui.js","utf8").replace(
  'await import("https://esm.sh/@supabase/supabase-js@2.86.0")',
  "await sdk"
);
const tick=()=>new Promise(resolve=>setImmediate(resolve));

async function start(failed=false){
  const elements=new Map(),local={teams:[{name:"Local synthetic",seasons:[]}]};
  let published,session=null,authCallback,rpcCount=0;
  const element=()=>({
    value:"",textContent:"",hidden:false,children:[],listeners:{},
    replaceChildren(){this.children=[];},
    append(child){this.children.push(child);},
    addEventListener(name,fn){this.listeners[name]=fn;},
    reportValidity:()=>true
  });
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const client={
    auth:{
      onAuthStateChange:fn=>{authCallback=fn;},
      getSession:async()=>({data:{session}}),
      getUser:async()=>({data:{user:session?.user}}),
      signOut:async()=>{session=null;authCallback("SIGNED_OUT",null);return {data:{}};}
    },
    from:table=>({select:()=>table==="gps_teams"?{order:async()=>({data:[{
      id:"team-"+session.user.id,owner_id:session.user.id,version:1,
      name:"Private "+session.user.id,seasons:[]
    }]})}:Promise.resolve({data:[]})}),
    rpc:async()=>{rpcCount++;return {data:null};}
  };
  const window={
    GPS_CLOUD_CONFIG:{enabled:true,url:"synthetic",key:"synthetic"},
    GPSApp:{
      replace:data=>{published=structuredClone(data);},
      localData:()=>structuredClone(local),message(){}
    }
  };
  // Reject during initialization, not before the consumer can attach a handler.
  const sdk={then:(resolve,reject)=>failed?reject(Error("SDK unavailable")):resolve({createClient:()=>client})};
  await vm.runInNewContext(source,{
    window,CloudStore,sdk,structuredClone,queueMicrotask,
    document:{getElementById:get,createElement:element,documentElement:{classList:{remove(){}}}},
    location:{origin:"http://localhost",pathname:"/"}
  });
  return {
    window,get,local,client,published:()=>published,rpcCount:()=>rpcCount,
    login:async id=>{session={user:{id,email:id+"@example.invalid"}};authCallback("SIGNED_IN",session);await tick();},
    click:async id=>{await get(id).listeners.click({preventDefault(){}});await tick();}
  };
}

test("enabled cloud starts empty and anonymous saves cannot overwrite preserved local data",async()=>{
  const f=await start();
  assert.equal(f.window.gpsCloud.active,true);
  assert.deepEqual(f.published(),{teams:[]});
  await assert.rejects(f.window.gpsCloud.save({teams:[{name:"New",seasons:[]}]}),/Recarga/);
  assert.equal(f.local.teams[0].name,"Local synthetic");
  assert.equal(f.rpcCount(),0);
});

test("SDK failure stays fail closed until the user explicitly opens local data",async()=>{
  const f=await start(true);
  assert.match(f.get("cloudStatus").textContent,/SDK unavailable/);
  assert.equal(f.window.gpsCloud.active,true);
  await f.click("openLocal");
  assert.equal(f.window.gpsCloud.active,false);
  assert.deepEqual(f.published(),f.local);
});

test("account switches and logout clear account data without importing local teams",async()=>{
  const f=await start();
  await f.login("A");
  assert.equal(f.published().teams[0].name,"Private A");
  await f.login("B");
  assert.equal(f.published().teams[0].name,"Private B");
  assert.equal(f.rpcCount(),0);
  await f.click("signOut");
  assert.deepEqual(f.published(),{teams:[]});
  assert.equal(f.window.gpsCloud.active,true);
  assert.equal(f.local.teams[0].name,"Local synthetic");
});

test("failed Auth logout clears data but explicitly warns that the session may return",async()=>{
  const f=await start();
  await f.login("A");
  f.client.auth.signOut=async()=>({error:{message:"network unavailable"}});
  await f.click("signOut");
  assert.deepEqual(f.published(),{teams:[]});
  assert.match(f.get("cloudStatus").textContent,/podría recuperarse al recargar/);
});
