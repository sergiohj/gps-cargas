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

async function start(failed=false,options={}){
  const elements=new Map(),local={teams:[{name:"Local synthetic",seasons:[]}]};
  const ids=new Set([...fs.readFileSync("index.html","utf8").matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
  const storage=new Map(options.recoveryUser?[["gps-password-recovery-user",options.recoveryUser]]:[]);
  const rootClasses=new Set();
  let published,session=options.session??null,authCallback,rpcCount=0;
  const element=()=>({
    value:"",textContent:"",hidden:false,children:[],listeners:{},
    replaceChildren(){this.children=[];},
    append(child){this.children.push(child);},
    addEventListener(name,fn){this.listeners[name]=fn;},
    focus(){},
    classList:{toggle(){}},
    reportValidity:()=>true
  });
  const get=id=>{assert.ok(ids.has(id),`Missing HTML element: ${id}`);if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const client={
    auth:{
      onAuthStateChange:fn=>{authCallback=fn;},
      getSession:async()=>{
        if(options.event)authCallback(options.event,session);
        return {data:{session}};
      },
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
    sessionStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    GPSApp:{
      replace:data=>{published=structuredClone(data);},
      localData:()=>structuredClone(local),message(){}
    }
  };
  // Reject during initialization, not before the consumer can attach a handler.
  const sdk={then:(resolve,reject)=>failed?reject(Error("SDK unavailable")):resolve({createClient:()=>client})};
  await vm.runInNewContext(source,{
    window,CloudStore,sdk,structuredClone,queueMicrotask,URLSearchParams,
    document:{addEventListener(){},getElementById:get,createElement:element,documentElement:{classList:{
      add:name=>rootClasses.add(name),remove:name=>rootClasses.delete(name),contains:name=>rootClasses.has(name)
    }}},
    location:{origin:"http://localhost",pathname:"/",hash:options.hash??"",search:options.search??""}
  });
  return {
    window,get,local,client,published:()=>published,rpcCount:()=>rpcCount,rootClasses,storage,
    login:async id=>{session={user:{id,email:id+"@example.invalid"}};authCallback("SIGNED_IN",session);await tick();},
    recover:async id=>{session={user:{id,email:id+"@example.invalid"}};authCallback("PASSWORD_RECOVERY",session);await tick();},
    submit:async id=>{await get(id).listeners.submit({preventDefault(){}});await tick();},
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

test("SDK failure keeps the login page visible without offering account data",async()=>{
  const f=await start(true);
  assert.match(f.get("cloudStatus").textContent,/SDK unavailable/);
  assert.equal(f.get("authGate").hidden,false);
  assert.equal(f.get("authForm").hidden,false);
  assert.equal(f.rootClasses.has("cloud-auth-required"),true);
  assert.deepEqual(f.published(),{teams:[]});
});

test("account switches and logout clear account data without importing local teams",async()=>{
  const f=await start();
  assert.equal(f.get("signOut").hidden,true);
  await f.login("A");
  assert.equal(f.get("authGate").hidden,true);
  assert.equal(f.get("signOut").hidden,false);
  assert.equal(f.rootClasses.has("cloud-auth-required"),false);
  assert.equal(f.published().teams[0].name,"Private A");
  await f.login("B");
  assert.equal(f.published().teams[0].name,"Private B");
  assert.equal(f.rpcCount(),0);
  await f.click("signOut");
  assert.deepEqual(f.published(),{teams:[]});
  assert.equal(f.get("authGate").hidden,false);
  assert.equal(f.get("signOut").hidden,true);
  assert.equal(f.rootClasses.has("cloud-auth-required"),true);
  assert.equal(f.window.gpsCloud.active,true);
  assert.equal(f.local.teams[0].name,"Local synthetic");
});

test("registration is a clean alternate state of the login form",async()=>{
  const f=await start();
  assert.equal(f.get("authTitle").textContent,"Inicia sesión");
  assert.equal(f.get("authSubmit").textContent,"Entrar");
  await f.click("signUp");
  assert.equal(f.get("authTitle").textContent,"Crea tu cuenta");
  assert.equal(f.get("authSubmit").textContent,"Crear cuenta");
  assert.equal(f.get("authPassword").minLength,12);
  await f.click("signUp");
  assert.equal(f.get("authTitle").textContent,"Inicia sesión");
  assert.equal(f.get("authPassword").minLength,0);
});

test("failed Auth logout clears data but explicitly warns that the session may return",async()=>{
  const f=await start();
  await f.login("A");
  f.client.auth.signOut=async()=>({error:{message:"network unavailable"}});
  await f.click("signOut");
  assert.deepEqual(f.published(),{teams:[]});
  assert.match(f.get("cloudStatus").textContent,/podría recuperarse al recargar/);
  assert.equal(f.get("signOut").hidden,true);
  assert.equal(f.get("retrySignOut").hidden,false);
  f.client.auth.signOut=async()=>{throw Error("connection lost");};
  await f.click("retrySignOut");
  assert.equal(f.get("retrySignOut").hidden,false);
  assert.match(f.get("cloudStatus").textContent,/connection lost/);
  let scope;
  f.client.auth.signOut=async options=>{scope=options.scope;return {data:{}};};
  await f.click("retrySignOut");
  assert.equal(scope,"global");
  assert.equal(f.get("retrySignOut").hidden,true);
  assert.equal(f.get("cloudStatus").textContent,"Sesión cerrada.");
});

test("recovery requests use an email-only form and the deployment URL without claiming delivery",async()=>{
  const f=await start();
  f.get("authPassword").value="old password";
  await f.click("recoverPassword");
  assert.equal(f.get("authTitle").textContent,"Recupera tu contraseña");
  assert.equal(f.get("authPassword").value,"");
  assert.equal(f.get("authPassword").disabled,true);
  assert.equal(f.get("authPasswordField").hidden,true);
  f.get("authEmail").value=" person@example.invalid ";
  let request;
  f.client.auth.resetPasswordForEmail=async(email,options)=>{
    request={email,...options};
    assert.equal(f.get("authSubmit").disabled,true);
    return {data:{}};
  };
  await f.submit("authForm");
  assert.deepEqual(request,{email:"person@example.invalid",redirectTo:"http://localhost/"});
  assert.match(f.get("cloudStatus").textContent,/Si la cuenta existe/);
  assert.equal(f.get("authSubmit").disabled,false);
  await f.click("backToSignIn");
  assert.equal(f.get("authPassword").disabled,false);
  assert.equal(f.get("authPasswordField").hidden,false);
});

test("recovery email errors are visible and leave the request retryable",async()=>{
  const f=await start();
  await f.click("recoverPassword");
  f.client.auth.resetPasswordForEmail=async()=>({error:{message:"Email rate limit exceeded"}});
  await f.submit("authForm");
  assert.equal(f.get("cloudStatus").textContent,"Email rate limit exceeded");
  assert.equal(f.get("authSubmit").disabled,false);
});

test("recovery callbacks show only the password form and successful changes open the account",async()=>{
  const f=await start();
  await f.recover("A");
  assert.equal(f.get("authTitle").textContent,"Nueva contraseña");
  assert.equal(f.get("authForm").hidden,true);
  assert.equal(f.get("authLinks").hidden,true);
  assert.equal(f.get("authConfirmation").hidden,true);
  assert.equal(f.get("passwordForm").hidden,false);
  assert.equal(f.get("authGate").hidden,false);
  assert.deepEqual(f.published(),{teams:[]});
  assert.equal(f.storage.get("gps-password-recovery-user"),"A");
  let saved;
  f.client.auth.updateUser=async input=>{saved=input.password;return {data:{}};};
  f.get("newPassword").value=f.get("confirmPassword").value="new synthetic password";
  await f.submit("passwordForm");
  assert.equal(saved,"new synthetic password");
  assert.equal(f.get("newPassword").value,"");
  assert.equal(f.get("confirmPassword").value,"");
  assert.equal(f.storage.has("gps-password-recovery-user"),false);
  assert.equal(f.get("authGate").hidden,true);
  assert.equal(f.published().teams[0].name,"Private A");
  assert.match(f.get("cloudStatus").textContent,/Contraseña actualizada/);
});

test("password changes require recovery, minimum length and matching confirmation; Auth errors preserve the form",async()=>{
  const f=await start();
  let updates=0;
  f.client.auth.updateUser=async()=>{updates++;return {error:{message:"Recovery session expired"}};};
  await f.submit("passwordForm");
  assert.match(f.get("cloudStatus").textContent,/Abre primero/);
  await f.recover("A");
  f.get("newPassword").value=f.get("confirmPassword").value="short";
  await f.submit("passwordForm");
  assert.match(f.get("cloudStatus").textContent,/12 caracteres/);
  f.get("newPassword").value="new synthetic password";
  await f.submit("passwordForm");
  assert.match(f.get("cloudStatus").textContent,/no coinciden/);
  assert.equal(updates,0);
  f.get("confirmPassword").value=f.get("newPassword").value;
  await f.submit("passwordForm");
  assert.equal(updates,1);
  assert.equal(f.get("cloudStatus").textContent,"Recovery session expired");
  assert.equal(f.get("passwordForm").hidden,false);
  assert.equal(f.get("passwordSubmit").disabled,false);
  assert.equal(f.storage.get("gps-password-recovery-user"),"A");
});

test("recovery stays on the password form at initial callback and after reloading the same tab",async()=>{
  const session={user:{id:"A",email:"A@example.invalid"}};
  for(const options of [{session,event:"PASSWORD_RECOVERY"},{session,recoveryUser:"A",event:"INITIAL_SESSION"}]){
    const f=await start(false,options);
    assert.equal(f.get("passwordForm").hidden,false);
    assert.equal(f.get("authGate").hidden,false);
    assert.deepEqual(f.published(),{teams:[]});
  }
  const other=await start(false,{session,recoveryUser:"B",event:"INITIAL_SESSION"});
  await tick();
  assert.equal(other.get("authGate").hidden,true);
});

test("signing out during password update cannot install the old account response",async()=>{
  const f=await start();
  await f.recover("A");
  let finish;
  f.client.auth.updateUser=()=>new Promise(resolve=>{finish=resolve;});
  f.get("newPassword").value=f.get("confirmPassword").value="new synthetic password";
  const pending=f.submit("passwordForm");
  await f.click("signOut");
  finish({data:{}});
  await pending;
  assert.equal(f.get("authGate").hidden,false);
  assert.equal(f.get("passwordForm").hidden,true);
  assert.equal(f.storage.has("gps-password-recovery-user"),false);
  assert.deepEqual(f.published(),{teams:[]});
  assert.match(f.get("cloudStatus").textContent,/sesión ha cambiado/);
});

test("expired recovery links show an explicit error and allow a fresh request",async()=>{
  for(const options of [{hash:"#error=access_denied&error_code=otp_expired"},{search:"?code=invalid-code"}]){
    const f=await start(false,options);
    assert.match(f.get("cloudStatus").textContent,/caducado, no es válido/);
    assert.equal(f.get("authGate").hidden,false);
    await f.click("recoverPassword");
    assert.equal(f.get("authSubmit").textContent,"Enviar enlace de recuperación");
  }
});

test("returning to login cancels recovery and clears its session and passwords",async()=>{
  const f=await start();
  await f.recover("A");
  f.get("newPassword").value=f.get("confirmPassword").value="discarded synthetic password";
  await f.click("backToSignIn");
  assert.equal(f.get("authTitle").textContent,"Inicia sesión");
  assert.equal(f.get("authForm").hidden,false);
  assert.equal(f.get("passwordForm").hidden,true);
  assert.equal(f.get("newPassword").value,"");
  assert.equal(f.get("confirmPassword").value,"");
  assert.equal(f.storage.has("gps-password-recovery-user"),false);
  assert.deepEqual(f.published(),{teams:[]});
});
