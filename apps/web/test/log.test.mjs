import assert from "node:assert/strict";
import { test } from "node:test";
import { logError } from "../src/lib/log.ts";

function captured(...args) {
  const original = console.error;
  const lines = [];
  console.error = (...parts) => lines.push(parts);
  try {
    logError(...args);
  } finally {
    console.error = original;
  }
  return lines[0];
}

test("database errors reach the log without the values in detail or cause", () => {
  const cause = Object.assign(new Error("duplicate key value"), { code: "23505", detail: "Key (email)=(someone@example.com) already exists." });
  const err = Object.assign(new Error("duplicate key value violates unique constraint"), { sqlState: "23505", constraint: "users_email_key", detail: cause.detail, cause });
  const [context, logged] = captured("request failed", err);
  assert.equal(context, "request failed");
  assert.deepEqual(logged, { name: "Error", message: err.message, sqlState: "23505", constraint: "users_email_key", table: undefined });
  assert.doesNotMatch(JSON.stringify(logged), /example\.com/);
});

test("raw pg errors are redacted too, other errors and values pass as they are", () => {
  const pgErr = Object.assign(new Error("bad"), { code: "22P02", detail: "secret" });
  assert.doesNotMatch(JSON.stringify(captured("x", pgErr)), /secret/);
  const plain = new Error("parser down");
  assert.deepEqual(captured("could not refresh match", 42, plain), ["could not refresh match", 42, plain]);
});
