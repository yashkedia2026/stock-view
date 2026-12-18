import assert from "node:assert/strict";
import test from "node:test";
import { XtsError, xtsResult } from "../lib/xts-response.ts";

const path = "instruments/quotes";
test("expired sessions trigger renewal even if the 401 body cannot be decoded", async () => {
  for (const body of [null, "<html>Unauthorized</html>"]) {
    assert.equal(
      await xtsResult(new Response(body, { status: 401 }), path),
      null,
    );
  }
  for (const description of [
    "Invalid token",
    "Token has expired",
    "Token is invalid",
  ]) {
    assert.equal(
      await xtsResult(Response.json({ type: "error", description }), path),
      null,
    );
  }
});

test("broker login failures, rate limits and outages do not trigger session renewal or expose upstream messages", async () => {
  for (const [endpoint, status] of [
    ["auth/login", 401],
    [path, 429],
    [path, 503],
    [path, 403],
  ]) {
    const response = Response.json(
      { type: "error", description: "sensitive upstream text" },
      { status },
    );
    await assert.rejects(xtsResult(response, endpoint), (error) => {
      assert.ok(error instanceof XtsError);
      assert.equal(error.status, status);
      assert.equal(error.endpoint, endpoint);
      assert.doesNotMatch(error.message, /sensitive/);
      return true;
    });
  }
  await assert.rejects(
    xtsResult(new Response("unexpected format"), path),
    /invalid-response/,
  );
});

test("broker data is preserved on success", async () => {
  const result = { listQuotes: ["row"] };
  assert.deepEqual(
    await xtsResult(Response.json({ type: "success", result }), path),
    result,
  );
});
