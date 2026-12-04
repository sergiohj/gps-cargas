"use strict";
// Enable only after applying the migration and running the database/Auth checks.
window.GPS_CLOUD_CONFIG = Object.freeze({
  enabled: false,
  url: "https://bhwmqclqfjqfayjjyorj.supabase.co",
  key: "sb_publishable_d2rBtdv63Qp036sC8N8twQ_uAiwdBkO"
});
if(window.GPS_CLOUD_CONFIG.enabled)document.documentElement.classList.add("cloud-starting");
