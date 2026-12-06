import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIp } from "../src/lib/clientIp.ts";

const ip = (headers) => clientIp(new Headers(headers));
const EDGE = "172.68.10.20"; // in 172.64.0.0/13

test("only what the proxy adds counts", () => {
  assert.equal(ip({}), null);
  assert.equal(ip({ "x-real-ip": "203.0.113.5", "x-forwarded-for": "1.1.1.1" }), "203.0.113.5");
  assert.equal(ip({ "x-forwarded-for": "9.9.9.9, 203.0.113.5" }), "203.0.113.5");
});

test("behind Cloudflare, each visitor is their own address", () => {
  assert.equal(ip({ "x-real-ip": EDGE, "cf-connecting-ip": "203.0.113.7" }), "203.0.113.7");
  assert.equal(ip({ "x-forwarded-for": `9.9.9.9, ${EDGE}`, "cf-connecting-ip": "2001:db8::1" }), "2001:db8::1");
  assert.equal(ip({ "x-real-ip": "2606:4700::1234", "cf-connecting-ip": "203.0.113.7" }), "203.0.113.7");
});

test("that header from anyone else, or malformed, is ignored", () => {
  assert.equal(ip({ "x-real-ip": "203.0.113.5", "cf-connecting-ip": "8.8.8.8" }), "203.0.113.5");
  assert.equal(ip({ "x-real-ip": "172.72.0.1", "cf-connecting-ip": "8.8.8.8" }), "172.72.0.1");
  assert.equal(ip({ "x-real-ip": "unknown", "cf-connecting-ip": "8.8.8.8" }), "unknown");
  assert.equal(ip({ "x-real-ip": EDGE, "cf-connecting-ip": "not an ip" }), EDGE);
  assert.equal(ip({ "x-real-ip": EDGE }), EDGE);
});
