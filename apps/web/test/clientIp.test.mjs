import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIp, limitAddress, visitorCountry } from "../src/lib/clientIp.ts";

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

test("limits count IPv6 by /64, however it is written", () => {
  assert.equal(limitAddress("203.0.113.5"), "203.0.113.5");
  assert.equal(limitAddress("::ffff:203.0.113.5"), "203.0.113.5");
  assert.equal(limitAddress("2001:db8:1:2::1"), limitAddress("2001:DB8:1:2:ffff:ffff:ffff:ffff"));
  assert.equal(limitAddress("2001:db8::1"), "2001:db8:0:0::/64");
  assert.notEqual(limitAddress("2001:db8:1:2::1"), limitAddress("2001:db8:1:3::1"));
  assert.equal(limitAddress("::1"), "0:0:0:0::/64");
  assert.equal(limitAddress("fe80::1%eth0"), "fe80::1%eth0");
  assert.equal(limitAddress("unknown"), "unknown");
});

test("the country counts only when Cloudflare says it", () => {
  const country = (headers) => visitorCountry(new Headers(headers));
  assert.equal(country({ "x-real-ip": EDGE, "cf-ipcountry": "AR" }), "AR");
  assert.equal(country({ "x-real-ip": "203.0.113.5", "cf-ipcountry": "AR" }), null);
  assert.equal(country({ "cf-ipcountry": "AR" }), null);
  for (const unknown of ["XX", "T1", "", "<b>"]) assert.equal(country({ "x-real-ip": EDGE, "cf-ipcountry": unknown }), null);
});
