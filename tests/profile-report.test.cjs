const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const constants = html.slice(html.indexOf("const metricLabels ="), html.indexOf("function isoDate("));
const helpers = html.slice(html.indexOf("function sessionExtremes("), html.indexOf("function routeFromHash("));
const calculations = "const values=(rows,key)=>rows.map(r=>r[key]).filter(n=>n!=null); const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;";
const run = (expression, context = {}) => vm.runInNewContext(`${constants}\n${calculations}\n${helpers}\n${expression}`, context);

test("session extremes include ties and zero but exclude missing data", () => {
  const players = [{ player: "A", sprints: 0 }, { player: "B", sprints: 4.5 }, { player: "C", sprints: 4.5 }, { player: "D", sprints: null }];
  const result = JSON.parse(run("JSON.stringify(sessionExtremes(players,'sprints'))", { players }));
  assert.equal(result.count, 3);
  assert.deepEqual(result.high, { value: 4.5, players: [players[1], players[2]] });
  assert.deepEqual(result.low, { value: 0, players: [players[0]] });
  assert.deepEqual(JSON.parse(run("JSON.stringify(sessionExtremes(players,'hsr'))", { players })), { count: 0, high: null, low: null });
});

test("player evolution orders sessions by date and name, keeps gaps and distinguishes same-day files", () => {
  const sessions = [
    { id: "b", date: "2026-10-02", name: "b.csv", players: [{ player: "A", max_speed: 30 }] },
    { id: "first", date: "2026-10-01", name: "first.csv", players: [{ player: "A", max_speed: 0 }] },
    { id: "a", date: "2026-10-02", name: "a.csv", players: [{ player: "A", max_speed: null }] },
    { id: "other", date: "2026-10-03", name: "other.csv", players: [{ player: "B", max_speed: 40 }] }
  ];
  const pairs = JSON.parse(run("JSON.stringify(playerTrendPairs(sessions,'A'))", { sessions }));
  assert.deepEqual(pairs.map(p => p.session.name), ["first.csv", "a.csv", "b.csv"]);
  const markup = run("trendMarkup(pairs,'max_speed')", { pairs });
  assert.match(markup, /2 de 3 sesiones con dato/);
  assert.equal((markup.match(/<polyline/g) || []).length, 2);
  assert.equal((markup.match(/<circle/g) || []).length, 2);
  assert.match(markup, /a\.csv<\/td><td>—/);
  assert.match(run("trendMarkup(pairs,'sprints')", { pairs }), /No hay datos/);
  assert.equal(sessions[0].name, "b.csv");
});

test("comparison aligns both players by session, with gaps, shared scale and accessible values", () => {
  const sessions = [
    { id: "1", date: "2026-10-01", name: "first.csv", players: [{ player: "A", sprints: 0 }, { player: "B", sprints: 4 }] },
    { id: "2", date: "2026-10-02", name: "second.csv", players: [{ player: "B", sprints: 8 }] },
    { id: "3", date: "2026-10-02", name: "third.csv", players: [{ player: "A", sprints: 5 }, { player: "B", sprints: null }] }
  ];
  const markup = run("trendMarkup(playerTrendPairs(sessions,'A'),'sprints',playerTrendPairs(sessions,'B'),['A','B'])", { sessions });
  assert.match(markup, /A: 2 de 3 sesiones con dato · B: 2 de 3 sesiones con dato/);
  assert.match(markup, /second\.csv<\/td><td>— <\/td><td>8/);
  assert.match(markup, /third\.csv<\/td><td>5 <\/td><td>—/);
  assert.equal((markup.match(/<polyline/g) || []).length, 3);
  assert.equal((markup.match(/<circle/g) || []).length, 4);
  assert.match(markup, /class="second"/);
  const cards = run("trendCards(playerTrendPairs(sessions,'A'))", { sessions });
  assert.equal((cards.match(/class="card trend-card"/g) || []).length, 8);
});

test("team means include the profiled player, ignore missing values and keep per-session counts", () => {
  const sessions = [
    { id: "1", date: "2026-10-01", name: "one.csv", players: [{ player: "A", sprints: 0 }, { player: "B", sprints: 6 }, { player: "C", sprints: null }] },
    { id: "2", date: "2026-10-02", name: "two.csv", players: [{ player: "B", sprints: 8 }, { player: "C", sprints: null }] },
    { id: "3", date: "2026-10-03", name: "three.csv", players: [{ player: "A", sprints: null }] }
  ];
  const means = JSON.parse(run("JSON.stringify(teamTrendPairs(sessions))", { sessions }));
  assert.deepEqual(means.map(p => [p.sprints, p.counts.sprints]), [[3, 2], [8, 1], [null, 0]]);
  const markup = run("trendMarkup(playerTrendPairs(sessions,'A'),'sprints',teamTrendPairs(sessions),['A','Media del equipo'])", { sessions });
  assert.match(markup, /3,00  <span class="muted">\(2 de 3 jugadores\)/);
  assert.match(markup, /—  <span class="muted">\(0 de 1 jugadores\)/);
  const summary = run("teamComparisonMarkup(playerTrendPairs(sessions,'A'),teamTrendPairs(sessions),'A')", { sessions });
  assert.match(summary, /5,50 <span class="muted">\(2 sesiones\)/);
});
