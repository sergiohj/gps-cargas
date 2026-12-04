const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const script = html.slice(html.lastIndexOf("<script>") + "<script>".length).split("function setScope(){")[0];
const key = "gps-carga-organization-v2";

function start(saved, failWrite = false) {
  let stored = saved, writes = 0;
  const message = { textContent: "", classList: { toggle() {} } };
  const context = vm.createContext({
    document: { getElementById: () => message },
    localStorage: {
      getItem: () => stored,
      setItem: (name, value) => {
        assert.equal(name, key);
        if (failWrite) throw Error("storage full");
        stored = value;
        writes++;
      }
    },
    structuredClone
  });
  vm.runInContext(script + "\nensureDefaultOrganization();", context);
  return {
    stored: () => stored,
    writes: () => writes,
    state: () => JSON.parse(vm.runInContext("JSON.stringify({organization,teamIndex,seasonIndex})", context)),
    message
  };
}

test("creates and selects empty defaults on a new browser and does not duplicate them", () => {
  const first = start(null);
  assert.deepEqual(first.state(), {
    organization: { teams: [{ name: "R. Majadahonda Cadete A", seasons: [{ name: "2026/2027", files: [] }] }] },
    teamIndex: 0,
    seasonIndex: 0
  });
  const reload = start(first.stored());
  assert.deepEqual(reload.state(), first.state());
  assert.equal(reload.writes(), 0);
});

test("preserves existing sessions and reuses matching team and season", () => {
  const csv = "dorsal;player;total_distance;minute_distance;hsr;sprints;num_acc_expl;num_dec_expl;hmld;max_speed\n1;Ejemplo;100;10;0;0;0;0;0;1";
  const data = { teams: [
    { name: "Otro", seasons: [{ name: "Anterior", files: [{ name: "01-01-2026.csv", csv }] }] },
    { name: " r. majadahonda cadete a ", seasons: [{ name: "2026/2027", files: [{ name: "02-01-2026.csv", csv }] }] }
  ] };
  const app = start(JSON.stringify(data));
  assert.deepEqual(app.state(), { organization: data, teamIndex: 1, seasonIndex: 0 });
  assert.equal(app.writes(), 0);
});

test("adds only the missing season without changing existing data", () => {
  const data = { teams: [{ name: "R. Majadahonda Cadete A", seasons: [{ name: "2025/2026", files: [] }] }] };
  const app = start(JSON.stringify(data));
  assert.deepEqual(app.state().organization.teams[0].seasons, [
    { name: "2025/2026", files: [] }, { name: "2026/2027", files: [] }
  ]);
  assert.equal(app.state().seasonIndex, 1);
});

test("adds the missing team without changing other teams", () => {
  const data = { teams: [{ name: "Otro", seasons: [{ name: "Anterior", files: [] }] }] };
  const app = start(JSON.stringify(data));
  assert.deepEqual(app.state().organization.teams[0], data.teams[0]);
  assert.deepEqual(app.state().organization.teams[1], {
    name: "R. Majadahonda Cadete A", seasons: [{ name: "2026/2027", files: [] }]
  });
  assert.equal(app.state().teamIndex, 1);
});

test("does not overwrite invalid data or discard data if saving fails", () => {
  const broken = start("not json");
  assert.equal(broken.stored(), "not json");
  assert.equal(broken.writes(), 0);
  assert.match(broken.message.textContent, /No se pudieron leer/);

  const saved = JSON.stringify({ teams: [{ name: "Otro", seasons: [] }] });
  const full = start(saved, true);
  assert.equal(full.stored(), saved);
  assert.deepEqual(full.state().organization, JSON.parse(saved));
  assert.match(full.message.textContent, /No se pudieron guardar/);
});

test("explicit deletions do not recreate default teams or seasons on reload", () => {
  for (const teams of [[], [{ name: "R. Majadahonda Cadete A", seasons: [] }]]) {
    const data = { teams, defaultsInitialized: true };
    const app = start(JSON.stringify(data));
    assert.deepEqual(app.state().organization, data);
    assert.equal(app.writes(), 0);
  }
});
