const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const helpers = html.slice(html.indexOf("const values ="), html.indexOf("function render(){"));
const signals = html.slice(html.indexOf("function playerSignals("), html.indexOf("function renderPlayerDetail(){"));

function calculate(sessions, pairs) {
  const context = vm.createContext({ sessions, pairs });
  return JSON.parse(vm.runInContext(`${helpers}\n${signals}\nJSON.stringify(playerSignals(pairs))`, context));
}

test("reports changes against earlier sessions without comparing the same day", () => {
  const player = distance => ({ player: "Prueba", total_distance: distance, hsr: null, sprints: null });
  const sessions = [
    { date: "2026-09-01", name: "a", players: [player(100)] },
    { date: "2026-09-02", name: "b", players: [player(100)] },
    { date: "2026-09-03", name: "c", players: [player(100)] },
    { date: "2026-09-04", name: "d", players: [player(200)] },
    { date: "2026-09-04", name: "e", players: [player(999)] }
  ];
  const result = calculate(sessions, [{ session: sessions[3], ...player(200) }]);
  assert.equal(result.eligible, 1);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].delta, 1);
  assert.equal(result.alerts[0].n, 3);
});

test("does not claim a comparison when history or a nonzero baseline is missing", () => {
  const previous = { player: "Prueba", total_distance: 0 };
  const sessions = ["01", "02", "03"].map(day => ({ date: `2026-09-${day}`, name: day, players: [previous] }));
  const current = { session: { date: "2026-09-04" }, player: "Prueba", total_distance: 100 };
  assert.deepEqual(calculate(sessions, [current]), { alerts: [], eligible: 0 });
  assert.deepEqual(calculate(sessions.slice(0, 2), [current]), { alerts: [], eligible: 0 });
});
