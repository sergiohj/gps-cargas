const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const helpers = html.slice(html.indexOf("const values ="), html.indexOf("function render(){"));
const periods = html.slice(html.indexOf("function sessionsInPeriod("), html.indexOf("function selectedSessions("));

test("comparison uses per-player means and counts only available values", () => {
  const sessions = [
    { players: [{ player: "A", total_distance: 100, hsr: 0 }, { player: "B", total_distance: 300, hsr: null }] },
    { players: [{ player: "A", total_distance: 200, hsr: null }] },
    { players: [{ player: "B", total_distance: 600, hsr: 20 }] }
  ];
  const context = vm.createContext({ sessions });
  const rows = JSON.parse(vm.runInContext(`${helpers}\nJSON.stringify(comparisonRows(sessions,"A","B"))`, context));
  assert.deepEqual(rows[0].first, { value: 150, count: 2 });
  assert.deepEqual(rows[0].second, { value: 450, count: 2 });
  assert.deepEqual(rows[1].first, { value: 0, count: 1 });
  assert.deepEqual(rows[1].second, { value: 20, count: 1 });
  assert.deepEqual(rows[2].first, { value: null, count: 0 });
});

test("periods include both window boundaries and exclude future sessions", () => {
  const sessions = ["01", "02", "16", "17", "24", "25", "30", "31"].map(day => ({
    id: day, date: `2026-10-${day}`
  }));
  const context = vm.createContext({ sessions });
  const ids = range => JSON.parse(vm.runInContext(`${periods}\nJSON.stringify(sessionsInPeriod(sessions,${JSON.stringify(range)},"30").map(s=>s.id))`, context));
  assert.deepEqual(ids("session"), ["30"]);
  assert.deepEqual(ids("7"), ["24", "25", "30"]);
  assert.deepEqual(ids("15"), ["16", "17", "24", "25", "30"]);
  assert.deepEqual(ids("30"), ["01", "02", "16", "17", "24", "25", "30"]);
  assert.deepEqual(ids("all"), sessions.map(s => s.id));
});

test("a single-session comparison does not merge files on the same day", () => {
  const sessions = [{ id: "a", date: "2026-10-30" }, { id: "b", date: "2026-10-30" }];
  const context = vm.createContext({ sessions });
  const result = JSON.parse(vm.runInContext(`${periods}\nJSON.stringify(sessionsInPeriod(sessions,"session","b"))`, context));
  assert.deepEqual(result, [sessions[1]]);
});

test("session comparison distinguishes totals from per-player means and missing data from zero", () => {
  const first = { players: [{ total_distance: 100, hsr: 0 }, { total_distance: 300, hsr: null }] };
  const second = { players: [{ total_distance: 900, hsr: null }] };
  const rows = mode => JSON.parse(vm.runInNewContext(`${helpers}\nJSON.stringify(sessionComparisonRows(first,second,"${mode}"))`, { first, second }));
  assert.deepEqual(rows("total")[0].first, { value: 400, count: 2 });
  assert.deepEqual(rows("total")[0].second, { value: 900, count: 1 });
  assert.deepEqual(rows("average")[0].first, { value: 200, count: 2 });
  assert.deepEqual(rows("average")[0].second, { value: 900, count: 1 });
  assert.deepEqual(rows("total")[1].first, { value: 0, count: 1 });
  assert.deepEqual(rows("total")[1].second, { value: null, count: 0 });
});
