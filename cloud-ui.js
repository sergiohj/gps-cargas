"use strict";
(async function() {
  const config=window.GPS_CLOUD_CONFIG, app=window.GPSApp;
  if(!config?.enabled)return;
  const get=id=>document.getElementById(id);
  const status=text=>{get("cloudStatus").textContent=text;};
  const clear=()=>{
    app.replace({teams:[]});
    get("cloudInvitations").replaceChildren();
    get("localImport").hidden=true;
    get("localImportTeam").replaceChildren();
    for(const id of ["authEmail","authPassword","newPassword","shareEmail","newTeam","newSeason"])get(id).value="";
    get("storageNotice").textContent="Modo nube. Sin copia local de los datos de tu cuenta.";
  };
  get("cloudPanel").open=true;
  let client, store, localSource=null, recovering=false;
  const guarded=action=>async event=>{
    event?.preventDefault();
    try {await action();}
    catch(error){status(error.message);app.message(error.message,true);}
  };
  get("openLocal").addEventListener("click",guarded(async()=>{
    store?.reset(store.user,false);
    localSource=null;app.replace(app.localData());
    get("storageNotice").textContent="Modo local de este dispositivo. No se envían CSV al servidor.";
    status("Modo local. Abrir la nube no copiará estos datos.");
  }));
  get("cloudControls").hidden=false;
  store=new CloudStore(null,clear);window.gpsCloud=store;store.reset(null);
  try {
    // Pinned SDK; only loaded when the deployment is explicitly activated.
    const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.86.0");
    client=createClient(config.url,config.key,{
      auth:{storage:window.sessionStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}
    });
    store.client=client;
    const check=result=>{if(result.error)throw Error(result.error.message);return result.data;};
    const redirect=location.origin+location.pathname;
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
        status(`Nube privada: ${user.email}. Los equipos compartidos son de solo lectura.`);
      }catch(error){if(epoch===store.epoch)store.reset(user);throw error;}
    }
    client.auth.onAuthStateChange((event,session)=>{
      if(event==="SIGNED_OUT"){
        store.reset(null);recovering=false;localSource=null;get("passwordForm").hidden=true;
        status("Sesión cerrada. Los datos de la cuenta se han retirado de la pantalla.");
      }else if(event==="PASSWORD_RECOVERY"){
        store.reset(session?.user??null);recovering=true;get("passwordForm").hidden=false;
        status("Introduce una nueva contraseña.");
      }else if(session?.user&&session.user.id!==store.user?.id){
        store.reset(session.user);
        // Do not await SDK calls inside its synchronous Auth callback.
        queueMicrotask(()=>guarded(openCloud)());
      }
    });
    get("authForm").addEventListener("submit",guarded(async()=>{
      const email=get("authEmail").value.trim(),password=get("authPassword").value;
      store.reset(null);check(await client.auth.signInWithPassword({email,password}));
      get("authPassword").value="";
      status("Sesión iniciada. Cargando equipos...");
    }));
    get("signUp").addEventListener("click",guarded(async()=>{
      if(!get("authForm").reportValidity())return;
      const email=get("authEmail").value.trim(),password=get("authPassword").value;
      if(password.length<12)throw Error("Usa una contraseña de al menos 12 caracteres.");
      check(await client.auth.signUp({email,password,options:{emailRedirectTo:redirect}}));
      get("authPassword").value="";
      status("Si el registro está permitido, recibirás la confirmación de correo. Revisa también spam.");
    }));
    get("recoverPassword").addEventListener("click",guarded(async()=>{
      if(!get("authEmail").reportValidity())return;
      check(await client.auth.resetPasswordForEmail(get("authEmail").value.trim(),{redirectTo:redirect}));
      status("Si la cuenta existe y el envío está configurado, recibirás un enlace de recuperación. Ábrelo en este navegador.");
    }));
    get("resendConfirmation").addEventListener("click",guarded(async()=>{
      if(!get("authEmail").reportValidity())return;
      check(await client.auth.resend({type:"signup",email:get("authEmail").value.trim(),options:{emailRedirectTo:redirect}}));
      status("Confirmación solicitada. Revisa tu correo; el envío depende de Auth/SMTP y sus límites.");
    }));
    get("passwordForm").addEventListener("submit",guarded(async()=>{
      if(!recovering)throw Error("Abre primero el enlace de recuperación.");
      check(await client.auth.updateUser({password:get("newPassword").value}));
      get("newPassword").value="";get("passwordForm").hidden=true;recovering=false;
      status("Contraseña actualizada. Abre la nube para cargar tus equipos.");
    }));
    get("openCloud").addEventListener("click",guarded(openCloud));
    get("signOut").addEventListener("click",guarded(async()=>{
      store.reset(null);localSource=null;
      // SDK signOut revokes refresh tokens, not already issued access JWTs.
      const result=await client.auth.signOut({scope:"global"});
      if(result.error)throw Error("La pantalla se ha limpiado, pero no se pudo cerrar la sesión en Auth; podría recuperarse al recargar. Reintenta el cierre: "+result.error.message);
      get("authEmail").value="";get("shareEmail").value="";
      status("Sesión cerrada. Los JWT ya emitidos caducan según la configuración de Auth.");
    }));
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
    status("Inicia sesión o regístrate. Los datos locales no se copiarán automáticamente.");
    const {session}=check(await client.auth.getSession());
    if(session&&!recovering&&store.user?.id!==session.user.id)await openCloud();
  }catch(error){
    status(`No se puede conectar a Supabase: ${error.message}. Puedes abrir los datos locales.`);
  }finally{
    document.documentElement.classList.remove("cloud-starting");
  }
})();
