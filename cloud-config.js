"use strict";
// Public browser configuration; database access is enforced by Supabase RLS.
window.GPS_CLOUD_CONFIG = Object.freeze({
  enabled: true,
  url: "https://bhwmqclqfjqfayjjyorj.supabase.co",
  key: "sb_publishable_d2rBtdv63Qp036sC8N8twQ_uAiwdBkO"
});
if(window.GPS_CLOUD_CONFIG.enabled)document.documentElement.classList.add("cloud-starting");
