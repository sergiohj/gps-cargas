const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");

const html=fs.readFileSync("index.html","utf8");

test("cloud login is a standalone page without app navigation or local/cloud utilities",()=>{
  const start=html.indexOf('<main class="auth-screen" id="authGate"');
  const end=html.indexOf("</main>",start);
  assert.notEqual(start,-1);
  assert.notEqual(end,-1);
  const gate=html.slice(start,end);
  assert.match(gate,/<h1 id="authTitle">Inicia sesión<\/h1>/);
  assert.match(gate,/id="authForm"/);
  assert.match(gate,/id="authSubmit"[^>]*>Entrar<\/button>/);
  assert.match(gate,/id="signUp"/);
  assert.doesNotMatch(gate,/data-view|menuToggle|openLocal|openCloud|copyLocal|signOut|Importar CSV/);
});

test("account, sharing and explicit local import tools stay under Settings",()=>{
  const settings=html.slice(html.indexOf('<section id="managementPanel"'),html.indexOf('<p class="foot">'));
  assert.match(settings,/id="cloudControls"/);
  assert.match(settings,/id="copyLocal"/);
  assert.match(settings,/id="shareForm"/);
  assert.doesNotMatch(html.slice(html.indexOf('<section id="homePanel"'),html.indexOf('<section id="analysisPanel"')),/id="cloudControls"|id="shareForm"|id="copyLocal"/);
});

test("sign out is initially hidden in the header and accessible on mobile",()=>{
  const header=html.slice(html.indexOf('<header class="app-header">'),html.indexOf("</header>"));
  assert.match(header,/<button id="signOut"[^>]*aria-label="Cerrar sesión"[^>]*hidden>/);
  assert.match(header,/<span class="sign-out-label"> Cerrar sesión<\/span>/);
  assert.equal((html.match(/id="signOut"/g)||[]).length,1);
});
