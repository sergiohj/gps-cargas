"use strict";
(function(root) {
  class CloudStore {
    constructor(client, onClear) {
      this.client=client;this.onClear=onClear;this.epoch=0;this.user=null;this.active=false;this.busy=false;this.rows=[];this.needsReload=true;
    }
    reset(user, active=true) {
      this.epoch++;this.user=user;this.active=active;this.rows=[];this.needsReload=true;this.onClear();
    }
    assertEpoch(epoch) {
      if(epoch!==this.epoch)throw Error("La sesión ha cambiado; se descartó la respuesta.");
    }
    async request(operation) {
      const epoch=this.epoch, user=this.user?.id;
      if(!this.active||!user)throw Error("Inicia sesión con un correo confirmado.");
      const result=await operation();
      if(epoch!==this.epoch||user!==this.user?.id)throw Error("La sesión ha cambiado; se descartó la respuesta.");
      if(result.error)throw Error(result.error.message);
      return result.data;
    }
    async reload() {
      return this.exclusive(async()=>{
        const epoch=this.epoch;
        const rows=await this.request(()=>this.client.from("gps_teams").select("*").order("name"));
        this.assertEpoch(epoch);
        this.rows=rows;this.needsReload=false;
        return {teams:rows.map(row=>({id:row.id,version:row.version,owner_id:row.owner_id,name:row.name,seasons:structuredClone(row.seasons)}))};
      });
    }
    writable(team) { return Boolean(this.user&&team?.owner_id===this.user.id); }
    async exclusive(operation) {
      if(this.busy)throw Error("Hay una operación pendiente. Espera antes de continuar.");
      this.busy=true;
      try { return await operation(); }
      finally { this.busy=false; }
    }
    async save(next) {
      return this.exclusive(async()=>{
        const epoch=this.epoch;
        if(this.needsReload)throw Error("Recarga la nube antes de guardar.");
        const changes=next.teams.filter(t=>{
          const previous=this.rows.find(r=>r.id===t.id);
          return !previous||previous.name!==t.name||JSON.stringify(previous.seasons)!==JSON.stringify(t.seasons);
        });
        if(changes.length!==1||next.teams.length<this.rows.length)throw Error("Solo se puede guardar un equipo por operación.");
        const changed=changes[0], previous=this.rows.find(r=>r.id===changed.id);
        if(previous&&!this.writable(changed))throw Error("El equipo compartido es de solo lectura.");
        if(previous&&changed.version!==previous.version)throw Error("La copia está desactualizada; recarga la nube.");
        this.needsReload=true;
        const data=await this.request(()=>this.client.rpc(previous?"gps_save_team":"gps_create_team",previous?
          {target:changed.id,expected_version:previous.version,team_name:changed.name,team_seasons:changed.seasons}:
          {team_name:changed.name,team_seasons:changed.seasons}));
        this.assertEpoch(epoch);
        const row=Array.isArray(data)?data[0]:data;
        if(!row?.id)throw Error("Respuesta de guardado no válida. Recarga antes de continuar.");
        Object.assign(changed,{id:row.id,version:row.version,owner_id:row.owner_id});
        this.rows=this.rows.filter(r=>r.id!==row.id).concat(row);
        this.needsReload=false;
        return next;
      });
    }
    async rpc(name,args) {
      return this.exclusive(()=>this.request(()=>this.client.rpc(name,args)));
    }
  }
  if(typeof module!=="undefined")module.exports={CloudStore};
  else root.CloudStore=CloudStore;
})(globalThis);
