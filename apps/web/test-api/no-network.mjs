// Preloaded into the server under test: it must not reach Microsoft or
// aoe2companion, only the fake parser on this machine.
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "127.0.0.1") return Promise.reject(new Error(`network blocked in tests: ${url.hostname}`));
  return real(input, init);
};
