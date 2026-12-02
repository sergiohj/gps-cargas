const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const helpers = html.slice(html.indexOf("function sortedPlayerRows("), html.indexOf("function routeFromHash("));
const sort = (rows, key, direction, nameKey = "player") => JSON.parse(vm.runInNewContext(
  `${helpers}\nJSON.stringify(sortedPlayerRows(rows,key,direction,nameKey))`,
  { rows, key, direction, nameKey }
));

test("session metrics sort numerically in both directions, keep missing values last and preserve source rows", () => {
  const rows = [
    { player: "C", total_distance: 10 },
    { player: "D", total_distance: null },
    { player: "B", total_distance: 0 },
    { player: "A", total_distance: 100 }
  ];
  assert.deepEqual(sort(rows, "total_distance", "asc").map(r => r.player), ["B", "C", "A", "D"]);
  assert.deepEqual(sort(rows, "total_distance", "desc").map(r => r.player), ["A", "C", "B", "D"]);
  assert.deepEqual(rows.map(r => r.player), ["C", "D", "B", "A"]);
});

test("session names and shirt numbers have the right ordering, including empty shirts", () => {
  const rows = [
    { player: "Zeta", dorsal: "2" },
    { player: "Ana", dorsal: "10" },
    { player: "Mario", dorsal: "" }
  ];
  assert.deepEqual(sort(rows, "player", "asc").map(r => r.player), ["Ana", "Mario", "Zeta"]);
  assert.deepEqual(sort(rows, "player", "desc").map(r => r.player), ["Zeta", "Mario", "Ana"]);
  assert.deepEqual(sort(rows, "dorsal", "asc").map(r => r.dorsal), ["2", "10", ""]);
  assert.deepEqual(sort(rows, "dorsal", "desc").map(r => r.dorsal), ["10", "2", ""]);
});

test("shared sorting retains analysis field names and breaks equal metric values by player name", () => {
  const rows = [{ name: "Zeta", distance: 100 }, { name: "Ana", distance: 100 }];
  assert.deepEqual(sort(rows, "distance", "desc", "name").map(r => r.name), ["Ana", "Zeta"]);
});
