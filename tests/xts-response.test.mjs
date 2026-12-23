import assert from "node:assert/strict";
import test from "node:test";
import {
  checkRejection,
  reuseOrLogin,
  XtsError,
  xtsResult,
  marketFailure,
  xtsCredential,
} from "../lib/xts-response.ts";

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

test("400 session errors renew, instrument errors expose only safe diagnostics", async () => {
  const rejected = (description, code) =>
    Response.json({ type: "error", description, code }, { status: 400 });
  for (const reason of [
    "Session has expired",
    "Invalid session",
    "User not logged in",
  ])
    assert.equal(await xtsResult(rejected(reason), path), null);
  await assert.rejects(
    xtsResult(rejected("Invalid instrument hidden-example", "e-1004"), path),
    (error) => {
      assert.deepEqual(marketFailure(error), {
        endpoint: path,
        upstreamStatus: 400,
        brokerCode: "e-1004",
        reason: "instrument",
      });
      return true;
    },
  );
  await assert.rejects(
    xtsResult(rejected("Too many requests", "private text"), path),
    (error) => error.message === "rate-limited" && !error.brokerCode,
  );
});

test("hosting values preserve punctuation and discard enclosing dotenv quotes", () => {
  assert.equal(xtsCredential(), "");
  assert.equal(xtsCredential('  "example#word"\n'), "example#word");
  assert.equal(xtsCredential("'example#word'"), "example#word");
  assert.equal(xtsCredential("a'b#c"), "a'b#c");
  assert.equal(xtsCredential(' "" '), "");
});

test("login errors only expose a safe category, never the submitted value", async () => {
  for (const [description, reason] of [
    ["Invalid secretKey: hidden-example", "login-credentials"],
    ["IP not whitelisted hidden-example", "login-network-policy"],
    ["App already logged in hidden-example", "login-session-conflict"],
    ["Too many attempts hidden-example", "rate-limited"],
    ["Details hidden-example", "rejected"],
  ]) {
    await assert.rejects(
      xtsResult(
        Response.json({ type: "error", description }, { status: 400 }),
        "auth/login",
      ),
      (error) => {
        assert.deepEqual(marketFailure(error), {
          endpoint: "auth/login",
          upstreamStatus: 400,
          reason,
        });
        return true;
      },
    );
  }
  assert.deepEqual(marketFailure(Error("private data")), {
    reason: "unexpected",
  });
});

test("cache age alone cannot force a login, including when validation is unavailable", async () => {
  let count = 0;
  const login = async () => {
    count++;
    return "new";
  };
  assert.equal(await reuseOrLogin("old", async () => true, login), "old");
  await assert.rejects(
    reuseOrLogin(
      "old",
      async () => {
        throw Error("timeout");
      },
      login,
    ),
    /timeout/,
  );
  assert.equal(count, 0);
  assert.equal(await reuseOrLogin("old", async () => false, login), "new");
  assert.equal(count, 1);
  assert.equal(
    await reuseOrLogin(undefined, async () => assert.fail(), login),
    "new",
  );
});

test("only a confirmed authentication rejection allows recovery after a generic 400", async () => {
  const error = new XtsError(path, 400, "rejected");
  await assert.rejects(
    checkRejection(error, async () => true),
    error,
  );
  await assert.rejects(
    checkRejection(error, async () => {
      throw Error("timeout");
    }),
    /timeout/,
  );
  assert.equal(await checkRejection(error, async () => false), null);
  for (const other of [
    new XtsError(path, 400, "instrument"),
    new XtsError(path, 429, "rate-limited"),
    new XtsError("instruments/indexlist", 400, "rejected"),
  ]) {
    await assert.rejects(
      checkRejection(other, async () => assert.fail()),
      other,
    );
  }
});

test("explicit session errors in alternate message fields are recognized without exposing responses", async () => {
  for (const body of [
    { message: "Session has been revoked" },
    { error: { message: "Access token is not valid" } },
  ]) {
    assert.equal(
      await xtsResult(Response.json(body, { status: 400 }), path),
      null,
    );
    await assert.rejects(
      xtsResult(Response.json(body, { status: 400 }), "auth/login"),
      XtsError,
    );
  }
});

test("Eureka missing authorization on data requests renews the session only for the observed rejection", async () => {
  const error = (
    code = "e-session-0006",
    description = "Token/Authorization not found",
  ) => Response.json({ type: "error", code, description }, { status: 400 });
  for (const endpoint of ["instruments/quotes", "instruments/ohlc"])
    assert.equal(await xtsResult(error(), endpoint), null);
  await assert.rejects(xtsResult(error(), "auth/login"), XtsError);
  await assert.rejects(xtsResult(error("other"), path), XtsError);
  await assert.rejects(
    xtsResult(error(undefined, "Request rejected"), path),
    XtsError,
  );
});
