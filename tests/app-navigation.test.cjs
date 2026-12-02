const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const routing = html.slice(html.indexOf("function routeFromHash("), html.indexOf("function render(){"));
const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)[1];

test("routes preserve names and filenames with reserved characters without accepting unknown sections", () => {
  const route = hash => JSON.parse(vm.runInNewContext(`${routing}\nJSON.stringify(routeFromHash(hash))`, { hash }));
  const name = "Prueba / A #1 & B";
  assert.deepEqual(route("#player/" + encodeURIComponent(name)), { page: "player", id: name });
  assert.deepEqual(route("#session/" + encodeURIComponent("sesión 01-10-2026.csv")), { page: "session", id: "sesión 01-10-2026.csv" });
  assert.deepEqual(route(""), { page: "home", id: "" });
  assert.equal(route("#compare").page, "home");
  assert.ok(route("#compare").error);
  assert.ok(route("#player/%E0%A4%A").error);
});

test("theme bootstrap honors valid explicit and saved preferences before system theme", () => {
  const theme = (search, saved, darkSystem, blocked = false) => {
    let result;
    vm.runInNewContext(bootstrap, {
      URLSearchParams,
      window: { location: { search }, matchMedia: () => ({ matches: darkSystem }) },
      localStorage: { getItem: () => { if (blocked) throw Error("blocked"); return saved; } },
      console: { warn() {} },
      document: { documentElement: { setAttribute: (_, value) => { result = value; } } }
    });
    return result;
  };
  assert.equal(theme("?scoutTheme=light", "dark", true), "light");
  assert.equal(theme("?scoutTheme=dark", "light", false), "dark");
  assert.equal(theme("", "dark", false), "dark");
  assert.equal(theme("", "light", true), "light");
  assert.equal(theme("?scoutTheme=invalid", null, true), "dark");
  assert.equal(theme("", null, false, true), "light");
});
