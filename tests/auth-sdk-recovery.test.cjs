const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {AuthClient}=require("@supabase/auth-js");
const {CloudStore}=require("../cloud-store.js");

const source=fs.readFileSync("cloud-ui.js","utf8").replace(
  'await import("https://esm.sh/@supabase/supabase-js@2.86.0")',"await sdk"
);
const storage=map=>({
  getItem:key=>map.get(key)??null,
  setItem:(key,value)=>map.set(key,value),
  removeItem:key=>map.delete(key)
});
const user={id:"10000000-0000-0000-0000-000000000001",email:"synthetic@example.invalid",aud:"authenticated",role:"authenticated"};
const token=()=>{
  const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,iat:Math.floor(Date.now()/1000),aud:"authenticated"})}.synthetic`;
};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

async function openTab({shared=new Map(),search="",rejectExchange=false,rejectUser=false}={}){
  const nodes=new Map(),tab=new Map(),requests=[];
  let published,auth;
  const node=()=>({
    value:"",textContent:"",hidden:false,children:[],listeners:{},
    replaceChildren(){this.children=[];},append(item){this.children.push(item);},
    addEventListener(name,fn){this.listeners[name]=fn;},focus(){},classList:{toggle(){}},
    reportValidity:()=>true
  });
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  const location={origin:"http://localhost",pathname:"/",search,hash:"",href:"http://localhost/"+search};
  const history={state:null,replaceState(_,__,url){
    const parsed=new URL(url,location.origin);
    location.search=parsed.search;location.hash=parsed.hash;location.href=parsed.href;
  }};
  const document={visibilityState:"hidden",addEventListener(){},removeEventListener(){},getElementById:get,createElement:node,documentElement:{classList:{add(){},remove(){}}}};
  const window={
    location,history,addEventListener(){},removeEventListener(){},
    sessionStorage:storage(tab),localStorage:storage(shared),
    GPS_CLOUD_CONFIG:{enabled:true,url:"https://synthetic.supabase.co",key:"synthetic"},
    GPSApp:{replace(data){published=structuredClone(data);history.replaceState(null,"",location.pathname+location.search+"#home");},message(){}}
  };
  const originalWindow=global.window,originalDocument=global.document;
  global.window=window;global.document=document;
  const sdk={createClient:(_,__,config)=>{
    auth=new AuthClient({
      ...config.auth,url:"https://synthetic.supabase.co/auth/v1",storageKey:"sb-synthetic-auth-token",
      autoRefreshToken:false,lock:async(_name,_timeout,action)=>action(),
      fetch:async(url,options={})=>{
        const path=new URL(url).pathname,body=options.body?JSON.parse(options.body):{};
        requests.push({path,body,method:options.method});
        let data;
        if(path.endsWith("/recover"))data={};
        else if(path.endsWith("/token")){
          if(rejectExchange)return new Response(JSON.stringify({msg:"Expired synthetic flow",code:"flow_state_expired"}),{status:400,headers:{"Content-Type":"application/json"}});
          data={access_token:token(),refresh_token:"synthetic-refresh",expires_in:3600,token_type:"bearer",user};
        }else if(path.endsWith("/user")){
          if(rejectUser)return new Response(JSON.stringify({msg:"Invalid synthetic token"}),{status:401,headers:{"Content-Type":"application/json"}});
          data=user;
        }else throw Error("Unexpected synthetic Auth request");
        return new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
      }
    });
    return {
      auth,from:()=>({select:()=>({order:async()=>({data:[]}),then:resolve=>resolve({data:[]})})})
    };
  }};
  try{
    await vm.runInNewContext(source,{window,document,location,history,URL,URLSearchParams,CloudStore,sdk,structuredClone,queueMicrotask});
    await tick();
    return {
      get,shared,tab,requests,auth,location,published:()=>published,
      click:async id=>{await get(id).listeners.click({preventDefault(){}});await tick();},
      submit:async id=>{await get(id).listeners.submit({preventDefault(){}});await tick();},
      async close(){await auth.stopAutoRefresh();auth.broadcastChannel?.close();global.window=originalWindow;global.document=originalDocument;}
    };
  }catch(error){global.window=originalWindow;global.document=originalDocument;throw error;}
}

test("pinned Auth SDK completes a real PKCE recovery exchange in a new tab and opens the new-password form",async()=>{
  const shared=new Map();
  const request=await openTab({shared});
  try{
    await request.click("recoverPassword");
    request.get("authEmail").value="synthetic@example.invalid";
    await request.submit("authForm");
    const recovery=request.requests.find(item=>item.path.endsWith("/recover"));
    assert.ok(recovery.body.code_challenge);
    assert.equal(recovery.body.code_challenge_method,"s256");
    assert.equal(request.tab.has("sb-synthetic-auth-token-code-verifier"),false);
    assert.match(JSON.parse(shared.get("sb-synthetic-auth-token-code-verifier")),/\/PASSWORD_RECOVERY$/);
  }finally{await request.close();}

  const callback=await openTab({shared,search:"?code=synthetic-code"});
  try{
    assert.equal(callback.get("authTitle").textContent,"Nueva contraseña");
    assert.equal(callback.get("passwordForm").hidden,false);
    assert.equal(callback.get("authGate").hidden,false);
    assert.deepEqual(callback.published(),{teams:[]});
    const exchange=callback.requests.find(item=>item.path.endsWith("/token"));
    assert.equal(exchange.body.auth_code,"synthetic-code");
    assert.ok(exchange.body.code_verifier);
    assert.ok(callback.requests.some(item=>item.path.endsWith("/user")));
    assert.equal(callback.shared.has("sb-synthetic-auth-token-code-verifier"),false);
    assert.equal(callback.shared.has("sb-synthetic-auth-token"),false);
    assert.equal(callback.location.search,"");
    callback.get("newPassword").value=callback.get("confirmPassword").value="synthetic new password";
    await callback.submit("passwordForm");
    assert.ok(callback.requests.some(item=>item.path.endsWith("/user")&&item.method==="PUT"));
    assert.equal(callback.get("authGate").hidden,true);
    assert.match(callback.get("cloudStatus").textContent,/Contraseña actualizada/);
  }finally{await callback.close();}
});

test("pinned Auth SDK rejected or expired callback never opens a recovery form",async()=>{
  for(const failure of [{rejectExchange:true},{rejectUser:true}]){
    const shared=new Map([["sb-synthetic-auth-token-code-verifier",JSON.stringify("synthetic-verifier/PASSWORD_RECOVERY")]]);
    const callback=await openTab({shared,search:"?code=invalid-synthetic-code",...failure});
    try{
      assert.equal(callback.get("passwordForm").hidden,true);
      assert.equal(callback.get("authGate").hidden,false);
      assert.deepEqual(callback.published(),{teams:[]});
      assert.match(callback.get("cloudStatus").textContent,/caducado|No se pudo validar/);
      assert.equal(callback.tab.has("gps-password-recovery-user"),false);
      assert.equal(callback.location.search,"");
    }finally{await callback.close();}
  }
});
