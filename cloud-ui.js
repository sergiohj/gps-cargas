"use strict";
(async function() {
  const config=window.GPS_CLOUD_CONFIG, app=window.GPSApp;
  if(!config?.enabled)return;
  const callbackParams=[location.search,location.hash].map(value=>new URLSearchParams((value||"").slice(1)));
  const callbackFailed=callbackParams.some(params=>params.has("error"));
  const authCode=callbackParams[0].get("code");
  const hasAuthCallback=callbackFailed||callbackParams[0].has("code")||callbackParams[1].has("access_token")||callbackParams[1].has("refresh_token");
  // Capture before clearing app data/routing; never leave callback credentials in history.
  if(hasAuthCallback){
    const params=new URLSearchParams(location.search);
    for(const key of ["code","error","error_code","error_description"])params.delete(key);
    const query=params.toString();
    history.replaceState(null,"",location.pathname+(query?"?"+query:"")+"#home");
  }
  const get=id=>document.getElementById(id);
  const status=(text,error=false)=>{
    get("cloudStatus").textContent=text;
    get("cloudStatus").classList.toggle("error",error);
    if(get("authGate").hidden)app.message(text,error);
  };
  const showAuth=()=>{get("signOut").hidden=true;get("retrySignOut").hidden=true;document.documentElement.classList.add("cloud-auth-required");get("authGate").hidden=false;};
  const showApp=()=>{get("signOut").hidden=false;get("retrySignOut").hidden=true;get("authGate").hidden=true;document.documentElement.classList.remove("cloud-auth-required");};
  let authMode="signin";
  const setAuthMode=mode=>{
    authMode=mode;
    const signingUp=mode==="signup",requesting=mode==="recover",updating=mode==="update";
    get("authTitle").textContent=updating?"Nueva contraseña":requesting?"Recupera tu contraseña":signingUp?"Crea tu cuenta":"Inicia sesión";
    get("authIntro").textContent=updating?"Usa al menos 12 caracteres y repite la nueva contraseña.":requesting?"Introduce tu correo para recibir un enlace. Ábrelo en este mismo navegador; puede ser en otra pestaña.":signingUp?"Regístrate para guardar tus equipos de forma privada.":"Accede a tus equipos y a los que han compartido contigo.";
    get("authSubmit").textContent=requesting?"Enviar enlace de recuperación":signingUp?"Crear cuenta":"Entrar";
    get("signUp").textContent=signingUp?"Ya tengo cuenta":"Crear cuenta";
    get("authForm").hidden=updating;
    get("passwordForm").hidden=!updating;
    get("authLinks").hidden=requesting||updating;
    get("authConfirmation").hidden=requesting||updating;
    get("backToSignIn").hidden=!requesting&&!updating;
    get("authPasswordField").hidden=requesting;
    get("authPassword").disabled=requesting;
    get("authPassword").value="";
    get("authPassword").autocomplete=signingUp?"new-password":"current-password";
    get("authPassword").minLength=signingUp?12:0;
  };
  showAuth();
  get("authGate").hidden=false;
  setAuthMode("signin");
  const clear=()=>{
    app.replace({teams:[]});
    get("cloudInvitations").replaceChildren();
    get("localImport").hidden=true;
    get("localImportTeam").replaceChildren();
    for(const id of ["authPassword","newPassword","confirmPassword","shareEmail","newTeam","newSeason"])get(id).value="";
    get("storageNotice").textContent="Modo nube. Sin copia local de los datos de tu cuenta.";
  };
  let client, store, localSource=null, recovering=false, processingCallback=hasAuthCallback, callbackBlocked=false;
  const guarded=action=>async event=>{
    event?.preventDefault();
    try {await action();}
    catch(error){status(error.message,true);}
  };
  get("cloudControls").hidden=false;
  store=new CloudStore(null,clear);window.gpsCloud=store;store.reset(null);
  try {
    // Pinned SDK; only loaded when the deployment is explicitly activated.
    const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.86.0");
    const verifierKey=`sb-${new URL(config.url).hostname.split(".")[0]}-auth-token-code-verifier`;
    // Share only the one-time PKCE verifier across tabs, not Auth sessions or account data.
    const authStorage={
      getItem(key){
        if(key!==verifierKey)return window.sessionStorage.getItem(key);
        return window.localStorage.getItem(key)??window.sessionStorage.getItem(key);
      },
      setItem(key,value){
        if(key===verifierKey){
          window.localStorage.setItem(key,value);
          window.sessionStorage.removeItem(key);
        }else window.sessionStorage.setItem(key,value);
      },
      removeItem(key){
        if(key===verifierKey)window.localStorage.removeItem(key);
        window.sessionStorage.removeItem(key);
      }
    };
    client=createClient(config.url,config.key,{
      auth:{storage:authStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}
    });
    store.client=client;
    const check=result=>{if(result.error)throw Error(result.error.message);return result.data;};
    const redirect=location.origin+location.pathname;
    const recoveryKey="gps-password-recovery-user";
    function showRecovery(user){
      store.reset(user);recovering=true;localSource=null;
      window.sessionStorage.setItem(recoveryKey,user.id);
      setAuthMode("update");showAuth();
      status("Introduce una nueva contraseña.");
    }
    async function invitations(){
      const rows=await store.request(()=>client.from("gps_invitations").select("id,team_id,email,accepted_by,expires_at"));
      const container=get("cloudInvitations");container.replaceChildren();
      for(const row of rows){
        const owner=store.rows.some(t=>t.id===row.team_id&&t.owner_id===store.user.id);
        const item=document.createElement("p"),button=document.createElement("button");
        item.textContent=owner?`${row.email}: ${row.accepted_by?"acceso de lectura":"pendiente"} `:"Invitación a un equipo (solo lectura) ";
        button.textContent=owner?"Revocar":row.accepted_by?"Aceptada":"Aceptar";
        button.disabled=!owner&&Boolean(row.accepted_by);
        button.addEventListener("click",guarded(async()=>{
          await store.rpc(owner?"gps_revoke_invitation":"gps_accept_invitation",{invitation:row.id});
          await openCloud();
        }));
        item.append(button);container.append(item);
      }
    }
    async function openCloud(){
      if(recovering||processingCallback||callbackBlocked)return;
      const entryEpoch=store.epoch;
      const {user}=check(await client.auth.getUser());
      store.assertEpoch(entryEpoch);
      if(!user){store.reset(null);throw Error("Inicia sesión para abrir tus equipos.");}
      store.reset(user);localSource=null;
      const epoch=store.epoch;
      try {
        const data=await store.reload();store.assertEpoch(epoch);app.replace(data);
        await invitations();
        store.assertEpoch(epoch);
        showApp();
        status(`Conectado como ${user.email}. Los equipos compartidos son de solo lectura.`);
      }catch(error){if(epoch===store.epoch)store.reset(user);throw error;}
    }
    document.addEventListener("gps-teams-changed",guarded(invitations));
    client.auth.onAuthStateChange((event,session)=>{
      if(event==="SIGNED_OUT"){
        store.reset(null);recovering=false;localSource=null;get("passwordForm").hidden=true;
        window.sessionStorage.removeItem(recoveryKey);
        get("authForm").hidden=false;get("authLinks").hidden=false;get("authEmail").value="";
        setAuthMode("signin");showAuth();
        status("Sesión cerrada.");
      }else if(processingCallback||callbackBlocked){
        // exchangeCodeForSession emits SIGNED_IN before returning its verified redirect type.
        return;
      }else if(event==="PASSWORD_RECOVERY"){
        if(session?.user)showRecovery(session.user);
      }else if(session?.user&&window.sessionStorage.getItem(recoveryKey)===session.user.id&&!recovering){
        showRecovery(session.user);
      }else if(!recovering&&session?.user&&session.user.id!==store.user?.id){
        store.reset(session.user);
        showAuth();
        // Do not await SDK calls inside its synchronous Auth callback.
        queueMicrotask(()=>{if(!recovering&&!processingCallback&&!callbackBlocked)guarded(openCloud)();});
      }
    });
    get("authForm").addEventListener("submit",guarded(async()=>{
      const email=get("authEmail").value.trim(),password=get("authPassword").value;
      if(authMode==="recover"){
        get("authSubmit").disabled=true;
        try {
          check(await client.auth.resetPasswordForEmail(email,{redirectTo:redirect}));
          status("Si la cuenta existe y el envío está configurado, recibirás un enlace de recuperación. Ábrelo en este mismo navegador; puede ser en otra pestaña.");
        }finally{get("authSubmit").disabled=false;}
        return;
      }
      if(authMode==="signup"){
        if(password.length<12)throw Error("Usa una contraseña de al menos 12 caracteres.");
        check(await client.auth.signUp({email,password,options:{emailRedirectTo:redirect}}));
        get("authPassword").value="";
        status("Si el registro está permitido, recibirás un correo para confirmar tu cuenta.");
        return;
      }
      callbackBlocked=false;store.reset(null);check(await client.auth.signInWithPassword({email,password}));
      get("authPassword").value="";
      status("Sesión iniciada. Cargando equipos...");
    }));
    get("signUp").addEventListener("click",()=>setAuthMode(authMode==="signup"?"signin":"signup"));
    get("recoverPassword").addEventListener("click",()=>{setAuthMode("recover");status("");get("authEmail").focus();});
    get("backToSignIn").addEventListener("click",guarded(async()=>{
      if(recovering){check(await client.auth.signOut({scope:"local"}));return;}
      callbackBlocked=false;setAuthMode("signin");status("");
    }));
    get("resendConfirmation").addEventListener("click",guarded(async()=>{
      if(!get("authEmail").reportValidity())return;
      check(await client.auth.resend({type:"signup",email:get("authEmail").value.trim(),options:{emailRedirectTo:redirect}}));
      status("Confirmación solicitada. Revisa tu correo; el envío depende de Auth/SMTP y sus límites.");
    }));
    get("passwordForm").addEventListener("submit",guarded(async()=>{
      if(!recovering)throw Error("Abre primero el enlace de recuperación.");
      const password=get("newPassword").value;
      if(password.length<12)throw Error("Usa una contraseña de al menos 12 caracteres.");
      if(password!==get("confirmPassword").value)throw Error("Las contraseñas no coinciden.");
      get("passwordSubmit").disabled=true;
      try {
        const epoch=store.epoch;
        check(await client.auth.updateUser({password}));
        store.assertEpoch(epoch);
        get("newPassword").value="";get("confirmPassword").value="";recovering=false;
        window.sessionStorage.removeItem(recoveryKey);
        setAuthMode("signin");
        await openCloud();
        status("Contraseña actualizada. Has accedido a tu cuenta.");
      }finally{get("passwordSubmit").disabled=false;}
    }));
    const signOut=guarded(async()=>{
      showAuth();
      store.reset(null);localSource=null;
      // SDK signOut revokes refresh tokens, not already issued access JWTs.
      try{
        check(await client.auth.signOut({scope:"global"}));
      }catch(error){
        get("retrySignOut").hidden=false;
        throw Error("La pantalla se ha limpiado, pero no se pudo cerrar la sesión en Auth; podría recuperarse al recargar. Reintenta el cierre: "+error.message);
      }
      status("Sesión cerrada.");
    });
    get("signOut").addEventListener("click",signOut);
    get("retrySignOut").addEventListener("click",signOut);
    get("copyLocal").addEventListener("click",guarded(async()=>{
      if(!store.active||!store.user)throw Error("Abre primero tu cuenta en la nube.");
      localSource=structuredClone(app.localData());
      get("localImportTeam").replaceChildren();
      localSource.teams.forEach((team,index)=>{
        const option=document.createElement("option");option.value=String(index);option.textContent=team.name;
        get("localImportTeam").append(option);
      });
      get("localImport").hidden=false;
      status("Selecciona un equipo local y confirma. Se creará un equipo NUEVO; no se fusiona ni borra nada.");
    }));
    get("confirmLocalImport").addEventListener("click",guarded(async()=>{
      const source=localSource?.teams[Number(get("localImportTeam").value)];
      if(!source)throw Error("Selecciona primero un equipo local.");
      const next={teams:store.rows.map(row=>({id:row.id,owner_id:row.owner_id,version:row.version,name:row.name,seasons:row.seasons}))};
      next.teams.push({name:source.name,seasons:structuredClone(source.seasons)});
      const epoch=store.epoch;
      await store.save(next);store.assertEpoch(epoch);localSource=null;get("localImport").hidden=true;
      app.replace(next);status("Equipo copiado a tu cuenta. El original local permanece intacto.");
    }));
    get("shareForm").addEventListener("submit",guarded(async()=>{
      const team=app.selectedTeam();
      if(!store.active||!store.writable(team))throw Error("Selecciona un equipo propio en la nube.");
      await store.rpc("gps_invite",{target:team.id,recipient:get("shareEmail").value.trim()});
      get("shareEmail").value="";await invitations();
      status("Invitación de lectura creada. No se ha enviado correo: comunica la URL de esta web al destinatario.");
    }));
    status("");
    if(hasAuthCallback){
      let callbackUser,callbackType;
      try{
        if(callbackFailed||!authCode)throw Error("callback unavailable");
        const exchanged=await client.auth.exchangeCodeForSession(authCode);
        if(exchanged.error)throw exchanged.error;
        const {session,redirectType}=exchanged.data;
        if(!session?.access_token)throw Error("callback session missing");
        const {user}=check(await client.auth.getUser(session.access_token));
        if(!user||user.id!==session.user?.id)throw Error("callback identity mismatch");
        window.sessionStorage.removeItem(recoveryKey);
        callbackUser=user;callbackType=redirectType;
      }catch(error){
        processingCallback=false;callbackBlocked=true;recovering=false;
        window.sessionStorage.removeItem(recoveryKey);store.reset(null);
        setAuthMode("signin");showAuth();
        const expired=callbackParams.some(params=>params.get("error_code")==="otp_expired")||error.code==="otp_expired"||error.code==="flow_state_expired";
        status(expired?"El enlace de recuperación ha caducado o ya se ha utilizado. Solicita uno nuevo.":"No se pudo validar el enlace de acceso. Solicita uno nuevo y ábrelo en el mismo navegador donde lo pediste; puedes usar otra pestaña.",true);
        return;
      }
      processingCallback=false;
      if(callbackType==="PASSWORD_RECOVERY")showRecovery(callbackUser);
      else await openCloud();
      return;
    }
    const {session}=check(await client.auth.getSession());
    if(session&&!recovering&&window.sessionStorage.getItem(recoveryKey)===session.user.id)showRecovery(session.user);
    if(session&&!recovering&&store.user?.id!==session.user.id)await openCloud();
  }catch(error){
    status(`No se puede conectar a Supabase: ${error.message}. Puedes abrir los datos locales.`);
  }finally{
    document.documentElement.classList.remove("cloud-starting");
  }
})();
