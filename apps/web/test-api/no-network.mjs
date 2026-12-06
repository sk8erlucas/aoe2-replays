// Preloaded into the server under test: it must not leave this machine. What it
// asks Microsoft and aoe2companion goes to the fakes in server.mjs instead
// (http://127.0.0.1:<port>/<host>/<path>); anything else fails.
const FAKED = new Set(["data.aoe2companion.com", "api.ageofempires.com"]);
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1") return real(input, init);
  if (FAKED.has(url.hostname)) return real(`${process.env.FAKE_UPSTREAM}/${url.hostname}${url.pathname}${url.search}`, init);
  return Promise.reject(new Error(`network blocked in tests: ${url.hostname}`));
};
