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
