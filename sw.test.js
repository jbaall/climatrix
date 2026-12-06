const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function fetchHandler(cachedIndex) {
  const handlers = {};
  const cache = {
    async match(request) {
      return request === "./index.html" ? cachedIndex : null;
    },
    async put() {}
  };
  const sandbox = {
    self: {
      location: { origin: "https://climatrix.test" },
      addEventListener(name, handler) { handlers[name] = handler; },
      skipWaiting() {},
      clients: { claim() {} }
    },
    caches: { async open() { return cache; } },
    fetch: async () => { throw new Error("offline"); },
    Response,
    URL,
    console
  };
  const source = fs.readFileSync(require.resolve("./sw.js"), "utf8");
  vm.runInNewContext(source, sandbox);
  return async (request) => {
    let response;
    handlers.fetch({ request, respondWith(value) { response = value; } });
    return response;
  };
}

test("offline navigations fall back to the cached app shell", async () => {
  const fetch = fetchHandler(new Response("<!doctype html><title>Climatrix</title>", {
    headers: { "Content-Type": "text/html" }
  }));
  const response = await fetch({
    method: "GET",
    url: "https://climatrix.test/offline-route",
    mode: "navigate"
  });
  assert.equal(response.headers.get("content-type"), "text/html");
  assert.match(await response.text(), /Climatrix/);
});

test("offline missing assets do not receive the app-shell HTML", async () => {
  const fetch = fetchHandler(new Response("<!doctype html><title>Climatrix</title>", {
    headers: { "Content-Type": "text/html" }
  }));
  const response = await fetch({
    method: "GET",
    url: "https://climatrix.test/missing.js",
    mode: "same-origin"
  });
  assert.equal(response.type, "error");
});

test("offline navigation fails explicitly if the app shell is not cached", async () => {
  const fetch = fetchHandler(null);
  const response = await fetch({
    method: "GET",
    url: "https://climatrix.test/offline-route",
    mode: "navigate"
  });
  assert.equal(response.type, "error");
});

test("online runtime caching stays bounded: tiles and APIs are not stored, navigations refresh one shell", async () => {
  const handlers = {};
  const stored = [];
  const sandbox = {
    self: {
      location: { origin: "https://climatrix.test" },
      addEventListener(name, handler) { handlers[name] = handler; },
      skipWaiting() {},
      clients: { claim() {} }
    },
    caches: { async open() { return { async match() { return null; }, async put(key) { stored.push(typeof key === "string" ? key : key.url); } }; } },
    fetch: async () => Object.assign(new Response("ok"), {}),
    Response,
    URL,
    console
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./sw.js"), "utf8"), sandbox);
  const ok = new Response("ok");
  sandbox.fetch = async () => ({ ok: true, type: "basic", clone: () => ok });
  const run = async (url, mode) => {
    let pending;
    handlers.fetch({ request: { method: "GET", url, mode }, respondWith(value) { pending = value; } });
    await pending;
  };
  await run("https://climatrix.test/data/tiles/flood/14/8800/6300.png", "no-cors");
  await run("https://climatrix.test/api/monitor", "cors");
  await run("https://climatrix.test/?open=dashboard&simulation=1&rain=60", "navigate");
  await run("https://climatrix.test/?open=dashboard&simulation=1&rain=12", "navigate");
  await run("https://climatrix.test/i18n/fr.json", "cors");
  assert.deepEqual(stored, ["./index.html", "./index.html", "https://climatrix.test/i18n/fr.json"]);
});
