const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const html=fs.readFileSync("index.html","utf8");
const validation=html.slice(html.indexOf("function notesForFile("),html.indexOf("function parseSession("));
const helpers=html.slice(html.indexOf("function resetSessionReport("),html.indexOf("function renderReportComparison("));

function fixture({cloud=false,writable=true,commit}={}){
  const nodes=new Map(),messages=[],saved=[];
  const node=id=>{
    if(!nodes.has(id))nodes.set(id,{value:"",textContent:"",className:""});
    return nodes.get(id);
  };
  const data={teams:[{name:"Team",seasons:[{name:"Season",files:[
    {name:"one.csv",csv:"original CSV",notes:"Original note"},
    {name:"two.csv",csv:"other CSV",notes:"Other note"}
  ]}]}]};
  const context=vm.createContext({
    data,structuredClone,node,
    window:{gpsCloud:cloud?{active:true,epoch:1,needsReload:false,writable:()=>writable}:undefined},
    setMessage:(...args)=>messages.push(args),
    commitOrganization:async next=>{
      saved.push(structuredClone(next));
      return commit?commit(next):true;
    }
  });
  vm.runInContext(`
    let organization=data,teamIndex=0,seasonIndex=0,sessionDetailId="one.csv",reportDraftSession="one.csv",reportSelection=[];
    let reportSavedNotes="Original note",reportNoteError="",reportNoteSave=null,saveBlocked=false;
    const $=node,team=()=>organization.teams[teamIndex],season=()=>team()?.seasons[seasonIndex];
    ${validation}\n${helpers}
    function render(){renderReportNotesState();}
    $("reportNotes").value="Original note";
    renderReportNotesState();
  `,context);
  return {
    node,messages,saved,
    run:code=>vm.runInContext(code,context),
    save:()=>vm.runInContext("saveSessionNotes()",context),
    state:()=>JSON.parse(vm.runInContext("JSON.stringify({organization,reportSavedNotes,reportNoteError,reportDraftSession,pending:Boolean(reportNoteSave)})",context))
  };
}

test("saving notes changes only the selected session and supports clearing saved text",async()=>{
  const f=fixture();
  f.node("reportNotes").value="A new note\n<script>literal text</script>";
  f.run("renderReportNotesState()");
  assert.equal(f.node("saveReportNotes").disabled,false);
  await f.save();
  let files=f.state().organization.teams[0].seasons[0].files;
  assert.equal(files[0].notes,"A new note\n<script>literal text</script>");
  assert.equal(files[0].csv,"original CSV");
  assert.deepEqual(files[1],{name:"two.csv",csv:"other CSV",notes:"Other note"});
  assert.equal(f.node("reportNotesStatus").textContent,"Notas guardadas con esta sesión.");
  assert.equal(f.node("saveReportNotes").disabled,true);
  f.node("reportNotes").value="";
  await f.save();
  files=f.state().organization.teams[0].seasons[0].files;
  assert.equal(files[0].notes,"");
  assert.equal(f.node("reportNotesPrint").textContent,"Sin observaciones.");
});

test("shared readers can see saved notes but cannot save changes",async()=>{
  const f=fixture({cloud:true,writable:false});
  assert.equal(f.node("reportNotes").value,"Original note");
  assert.equal(f.node("reportNotes").readOnly,true);
  assert.equal(f.node("saveReportNotes").disabled,true);
  f.node("reportNotes").value="Forbidden";
  await f.save();
  assert.equal(f.saved.length,0);
  assert.match(f.state().reportNoteError,/solo lectura/);
  assert.equal(f.state().organization.teams[0].seasons[0].files[0].notes,"Original note");
});

test("failed note saves keep the draft, original persisted data and an explicit error",async()=>{
  const f=fixture({commit:()=>false});
  f.node("reportNotes").value="Unsaved draft";
  await f.save();
  assert.equal(f.node("reportNotes").value,"Unsaved draft");
  assert.equal(f.state().organization.teams[0].seasons[0].files[0].notes,"Original note");
  assert.match(f.node("reportNotesStatus").textContent,/No se pudieron guardar/);
  assert.equal(f.node("saveReportNotes").disabled,false);
});

test("pending saves lock their editor and never restore notes after switching users",async()=>{
  let finish;
  const f=fixture({cloud:true,commit:()=>new Promise(resolve=>{finish=resolve;})});
  f.node("reportNotes").value="Account A draft";
  const pending=f.save();
  assert.equal(f.node("reportNotes").readOnly,true);
  assert.equal(f.node("saveReportNotes").disabled,true);
  await f.save();
  assert.equal(f.saved.length,1);
  f.run('window.gpsCloud.epoch++;organization={teams:[]};resetSessionReport();');
  finish(true);await pending;
  assert.deepEqual(f.state().organization,{teams:[]});
  assert.equal(f.node("reportNotes").value,"");
  assert.equal(f.node("reportNotesPrint").textContent,"");
  assert.equal(f.node("saveReportNotes").disabled,true);
});

test("finishing a save for another session does not overwrite the current draft",async()=>{
  let finish;
  const f=fixture({commit:()=>new Promise(resolve=>{finish=resolve;})});
  f.node("reportNotes").value="Saved first session";
  const pending=f.save();
  f.run('sessionDetailId="two.csv";reportDraftSession="two.csv";reportSavedNotes="Other note";$("reportNotes").value="Current second-session draft";');
  finish(true);await pending;
  const files=f.state().organization.teams[0].seasons[0].files;
  assert.equal(files[0].notes,"Saved first session");
  assert.equal(files[1].notes,"Other note");
  assert.equal(f.node("reportNotes").value,"Current second-session draft");
  assert.equal(f.node("reportNotesStatus").textContent,"Cambios sin guardar.");
});

test("legacy files have empty notes and oversized or invalid notes are rejected explicitly",async()=>{
  const f=fixture();
  assert.equal(f.run('notesForFile({name:"legacy.csv"})'),"");
  assert.throws(()=>f.run('notesForFile({notes:123})'),/texto/);
  assert.throws(()=>f.run('notesForFile({notes:"x".repeat(5001)})'),/5000/);
  f.node("reportNotes").value="x".repeat(5001);
  await f.save();
  assert.equal(f.saved.length,0);
  assert.match(f.state().reportNoteError,/5000/);
});
