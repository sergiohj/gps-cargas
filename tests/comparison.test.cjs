const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const helpers = html.slice(html.indexOf("const values ="), html.indexOf("function render(){"));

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
