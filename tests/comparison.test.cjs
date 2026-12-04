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

test("custom periods include both dates and every file on those dates without using a reference session", () => {
  const sessions = [
    { id: "before", date: "2026-10-01" },
    { id: "start-a", date: "2026-10-02" },
    { id: "start-b", date: "2026-10-02" },
    { id: "end", date: "2026-10-30" },
    { id: "after", date: "2026-10-31" }
  ];
  const ids = (start, end) => JSON.parse(vm.runInNewContext(`${periods}\nJSON.stringify(sessionsInPeriod(sessions,"custom","missing",start,end).map(s=>s.id))`, { sessions, start, end }));
  assert.deepEqual(ids("2026-10-02", "2026-10-30"), ["start-a", "start-b", "end"]);
  assert.deepEqual(ids("2026-10-02", "2026-10-02"), ["start-a", "start-b"]);
  assert.deepEqual(ids("2026-11-01", "2026-11-30"), []);
  assert.deepEqual(sessions.map(s => s.id), ["before", "start-a", "start-b", "end", "after"]);
});

test("custom dates reject incomplete, reversed and impossible ranges with an explicit error", () => {
  for (const [start, end] of [["", ""], ["2026-10-01", ""], ["", "2026-10-01"], ["2026-10-03", "2026-10-02"], ["2026-02-29", "2026-03-01"], ["invalid", "2026-10-01"]]) {
    const result = JSON.parse(vm.runInNewContext(`${periods}\nJSON.stringify({error:dateRangeError(start,end),sessions:sessionsInPeriod([{date:"2026-10-02"}],"custom","",start,end)})`, { start, end }));
    assert.ok(result.error);
    assert.deepEqual(result.sessions, []);
  }
  assert.equal(vm.runInNewContext(`${periods}\ndateRangeError("2028-02-29","2028-03-01")`), "");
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

test("player comparison shows greatest, least and mean session maxima rather than running speeds", () => {
  const sessions = [25, 27, 26, 29, 28, null].map((speed, i) => ({
    id: String(i), date: `2026-10-${String(i + 1).padStart(2, "0")}`,
    players: [{ player: "A", max_speed: speed, average_speed: 5, minute_distance: 90 }, { player: "B", max_speed: null }]
  }));
  const rows = JSON.parse(vm.runInNewContext(`${helpers}\nJSON.stringify(comparisonRows(sessions,"A","B"))`, { sessions }));
  const row = key => rows.find(r => r.key === key);
  assert.deepEqual(row("max_speed").first, { value: 29, count: 5 });
  assert.deepEqual(row("max_speed_min").first, { value: 25, count: 5 });
  assert.deepEqual(row("max_speed_mean").first, { value: 27, count: 5 });
  assert.deepEqual(row("minute_distance").first, { value: 90, count: 6 });
  for (const key of ["max_speed", "max_speed_min", "max_speed_mean"]) {
    assert.deepEqual(row(key).second, { value: null, count: 0 });
  }
  const single = JSON.parse(vm.runInNewContext(`${periods}\n${helpers}\nJSON.stringify(comparisonRows(sessionsInPeriod(sessions,"session","2"),"A","B"))`, { sessions }));
  for (const key of ["max_speed", "max_speed_min", "max_speed_mean"]) {
    assert.deepEqual(single.find(r => r.key === key).first, { value: 26, count: 1 });
  }
});

test("session totals never add speeds or intensities and ignore unavailable values", () => {
  const first = { players: [
    { max_speed: 30, minute_distance: 100, hmld: 50 },
    { max_speed: 0, minute_distance: 80, hmld: 30 },
    { max_speed: null, minute_distance: null, hmld: null }
  ] };
  for (const mode of ["total", "average"]) {
    const rows = JSON.parse(vm.runInNewContext(`${helpers}\nJSON.stringify(sessionComparisonRows(first,null,mode))`, { first, mode }));
    const row = key => rows.find(r => r.key === key);
    assert.deepEqual(row("max_speed").first, { value: 30, count: 2 });
    assert.deepEqual(row("max_speed_mean").first, { value: 15, count: 2 });
    assert.deepEqual(row("max_speed_min").first, { value: 0, count: 2 });
    assert.deepEqual(row("minute_distance").first, { value: 90, count: 2 });
    assert.deepEqual(row("hmld").first, { value: mode === "total" ? 80 : 40, count: 2 });
    assert.deepEqual(row("max_speed_min").second, { value: null, count: 0 });
  }
});
