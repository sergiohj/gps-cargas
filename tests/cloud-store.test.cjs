const test=require("node:test");
const assert=require("node:assert/strict");
const {CloudStore}=require("../cloud-store.js");
const row=(owner="a")=>({id:"team",owner_id:owner,name:"Synthetic",seasons:[],version:1});

function fixture(initial=[row()]) {
  let rows=structuredClone(initial), clearCount=0, calls=[];
  const client={
    from:()=>({select:()=>({order:async()=>({data:structuredClone(rows),error:null})})}),
    rpc:async(name,args)=>{
      calls.push({name,args});
      if(name==="gps_save_team"&&args.expected_version!==rows[0].version)return {error:{message:"concurrent change"}};
      const saved={...rows[0],name:args.team_name,seasons:args.team_seasons,version:(rows[0]?.version??0)+1};
      rows=[saved];return {data:structuredClone(saved)};
    }
  };
  const store=new CloudStore(client,()=>clearCount++);
  store.reset({id:"a"});
  return {store,client,calls,clearCount:()=>clearCount,rows:()=>rows,setRows:value=>{rows=value;}};
}

test("authenticated cloud persistence round trips seasons without a local write",async()=>{
  const f=fixture(), next=await f.store.reload();
  next.teams[0].seasons.push({name:"2026",files:[{name:"synthetic.csv",csv:"synthetic only"}]});
  await f.store.save(next);
  assert.equal(next.teams[0].version,2);
  assert.deepEqual((await f.store.reload()).teams,next.teams);
  assert.equal(f.calls[0].args.expected_version,1);
});

test("anonymous and read-only users cannot initiate writes",async()=>{
  const f=fixture([row("b")]),next=await f.store.reload();
  next.teams[0].name="Changed";
  await assert.rejects(f.store.save(next),/solo lectura/);
  assert.equal(f.calls.length,0);
  f.store.reset(null);
  await assert.rejects(f.store.reload(),/Inicia sesión/);
  assert.deepEqual(f.store.rows,[]);
});

test("switching account or logging out discards delayed reads and clears previous data",async()=>{
  for(const user of [{id:"b"},null]){
    const f=fixture();let finish;
    f.client.from=()=>({select:()=>({order:()=>new Promise(resolve=>{finish=resolve;})})});
    const pending=f.store.reload();
    f.store.reset(user);
    finish({data:[row()]});
    await assert.rejects(pending,/sesión ha cambiado/);
    assert.deepEqual(f.store.rows,[]);
    assert.equal(f.clearCount(),2);
  }
});

test("switching account while saving never installs old account response",async()=>{
  const f=fixture(),next=await f.store.reload();let finish;
  f.client.rpc=()=>new Promise(resolve=>{finish=resolve;});
  next.teams[0].name="Changed";
  const pending=f.store.save(next);
  f.store.reset({id:"b"});
  finish({data:{...row(),name:"Changed",version:2}});
  await assert.rejects(pending,/sesión ha cambiado/);
  assert.deepEqual(f.store.rows,[]);
  assert.equal(next.teams[0].version,1);
});

test("concurrent saves are rejected and stale writes require a reload",async()=>{
  const f=fixture(),next=await f.store.reload();let finish;
  const original=f.client.rpc;
  f.client.rpc=(...args)=>new Promise(resolve=>{finish=()=>original(...args).then(resolve);});
  next.teams[0].name="Changed";
  const pending=f.store.save(next);
  await assert.rejects(f.store.save(next),/operación pendiente/);
  await assert.rejects(f.store.reload(),/operación pendiente/);
  finish();await pending;
  f.client.rpc=original;
  f.setRows([{...f.rows()[0],version:3}]);
  next.teams[0].name="Stale";
  await assert.rejects(f.store.save(next),/concurrent change/);
  await assert.rejects(f.store.save(next),/Recarga/);
  assert.equal(f.rows()[0].version,3);
});

test("explicit local import always creates a new owned team, never uses source IDs",async()=>{
  const f=fixture(),next=await f.store.reload();
  next.teams.push({name:"Local synthetic",seasons:[{name:"2026",files:[]}]});
  await f.store.save(next);
  assert.equal(f.calls[0].name,"gps_create_team");
  assert.deepEqual(Object.keys(f.calls[0].args).sort(),["team_name","team_seasons"]);
});

test("network ambiguity blocks automatic retry to avoid duplicate imports",async()=>{
  const f=fixture(),next=await f.store.reload();
  next.teams.push({name:"Local synthetic",seasons:[]});
  f.client.rpc=async()=>{throw Error("network unavailable");};
  await assert.rejects(f.store.save(next),/network unavailable/);
  await assert.rejects(f.store.save(next),/Recarga/);
});
