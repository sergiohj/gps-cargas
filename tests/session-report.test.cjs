const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const html=fs.readFileSync("index.html","utf8");
const constants=html.slice(html.indexOf("const metricLabels ="),html.indexOf("function isoDate("));
const sorting=html.slice(html.indexOf("function sortedPlayerRows("),html.indexOf("function sortableHeaders("));
const report=html.slice(html.indexOf("function sessionReportRows("),html.indexOf("function routeFromHash("));
const run=(code,context={})=>vm.runInNewContext(`${constants}\nconst avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;\n${sorting}\n${report}\n${code}`,context);

test("session report calculates per-metric means, excludes missing data and keeps zero",()=>{
  const players=[{player:"A",sprints:0,max_speed:20},{player:"B",sprints:6,max_speed:30},{player:"C",sprints:null,max_speed:null}];
  const stats=JSON.parse(run("JSON.stringify(sessionReportRows(players))",{players}));
  assert.deepEqual(stats.find(row=>row.key==="sprints"),{key:"sprints",label:"Sprints",count:2,mean:3,max:6});
  assert.equal(stats.find(row=>row.key==="max_speed").mean,25);
  assert.equal(stats.find(row=>row.key==="hsr").mean,null);
});

test("report bars use the full-team reference for selected players, escape names and paginate long charts",()=>{
  const players=Array.from({length:23},(_,i)=>({player:i===0?"<img onerror=alert(1)>":`Player ${i}`,sprints:i===1?null:i}));
  const chart=run("sessionReportBars(players,'sprints','Sprints')",{players});
  assert.equal((chart.match(/class="card report-chart"/g)||[]).length,3);
  assert.match(chart,/21–23 de 23/);
  assert.match(chart,/&lt;img onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(chart,/<img|NaN|Infinity/);
  assert.match(chart,/22 de 23 jugadores con dato/);
  const selected=run("sessionReportBars(players.slice(0,2),'sprints','Sprints',players)",{players});
  assert.match(selected,/Escala: 0 — 22/);
  assert.match(selected,/Media del equipo: 11,45/);
  assert.match(selected,/>—<\/span>/);
  const zero=run("sessionReportBars([{player:'A',sprints:0},{player:'B',sprints:null}],'sprints','Sprints')");
  assert.match(zero,/width:0%/);
  assert.doesNotMatch(zero,/NaN|Infinity/);
});

test("unavailable report clears notes, selected players and all rendered account data",()=>{
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{value:"private note",textContent:"private data",replaceChildren(){this.textContent="";}});return nodes.get(id);};
  run("let reportDraftSession='old',reportSelection=['private'],reportSavedNotes='private note',reportNoteError='',reportNoteSave=null; renderSessionReport();",{
    sessions:[],sessionDetailId:"missing",document:{getElementById:node}
  });
  assert.equal(node("reportNotes").value,"");
  assert.equal(node("reportNotesPrint").textContent,"");
  assert.equal(node("reportDataRows").textContent,"");
  assert.equal(node("reportContent").hidden,true);
  assert.equal(node("printSessionReport").disabled,true);
});
