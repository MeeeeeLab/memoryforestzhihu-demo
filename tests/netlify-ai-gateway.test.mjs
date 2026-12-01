import assert from "node:assert/strict";
import { test } from "node:test";
import gateway, { config } from "../netlify/edge-functions/memory-forest-ai.js";

const origin = "https://review.example.test";
const ai = "/api/memory-cues";
const fixture = {
  DEMO_AI_ORIGIN: origin,
  DEMO_AI_PROXY_SECRET: "a1".repeat(32),
};

function netlify(t, values = fixture) {
  const previous = globalThis.Netlify;
  globalThis.Netlify = { env: { get: name => values[name] } };
  t.after(() => { globalThis.Netlify = previous; });
}

function request({ path = ai, site = origin, method = "POST", originHeader = origin, body, extra = {} } = {}) {
  const headers = new Headers(extra);
  if (originHeader !== null) headers.set("Origin", originHeader);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(site + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

function rejectForwarding() {
  assert.fail("This request must not reach Next.js.");
}

test("declares only the AI route and a native rate limit per IP and domain", () => {
  assert.equal(config.path, ai);
  assert.equal(config.onError, "fail");
  assert.deepEqual(config.rateLimit, {
    windowLimit: 60,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  });
});

test("rejects other routes and methods", async t => {
  netlify(t);
  const context = { next: rejectForwarding };
  const removedSession = await gateway(request({ path: "/api/reviewer-session" }), context);
  assert.equal(removedSession.status, 404);
  const wrongMethod = await gateway(request({ method: "GET" }), context);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("Allow"), "POST");
});

test("fails closed on wrong origin, missing or invalid IP, and missing or invalid proxy proof", async t => {
  const values = { ...fixture };
  netlify(t, values);
  for (const [options, ip, proof] of [
    [{ originHeader: null }, "192.0.2.1", fixture.DEMO_AI_PROXY_SECRET],
    [{ originHeader: "https://other.example.test" }, "192.0.2.1", fixture.DEMO_AI_PROXY_SECRET],
    [{ site: "https://other.example.test" }, "192.0.2.1", fixture.DEMO_AI_PROXY_SECRET],
    [{ extra: { "X-Forwarded-For": "192.0.2.1" } }, undefined, fixture.DEMO_AI_PROXY_SECRET],
    [{}, "127.0.0.1,192.0.2.1", fixture.DEMO_AI_PROXY_SECRET],
    [{}, "::1:garbage", fixture.DEMO_AI_PROXY_SECRET],
    [{}, "192.0.2.1", undefined],
    [{}, "192.0.2.1", "not-a-valid-proof"],
  ]) {
    values.DEMO_AI_PROXY_SECRET = proof;
    const incoming = request({ ...options, body: { text: "fixture" } });
    const response = await gateway(incoming, { ip, next: rejectForwarding });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(incoming.bodyUsed, false);
  }
});

test("overwrites internal headers, removes credentials, and passes through a 429", async t => {
  netlify(t);
  const incoming = request({
    body: { text: "synthetic fixture" },
    extra: {
      "X-Memory-Forest-AI-Proxy": "untrusted",
      "X-Memory-Forest-Client-IP": "203.0.113.2",
      Authorization: "synthetic untrusted credential",
      Cookie: "obsolete=synthetic",
    },
  });
  const response = await gateway(incoming, {
    ip: "2001:0db8::1",
    async next(...args) {
      assert.deepEqual(args, []);
      assert.equal(incoming.bodyUsed, false);
      assert.equal(incoming.headers.get("X-Memory-Forest-AI-Proxy"), fixture.DEMO_AI_PROXY_SECRET);
      assert.equal(incoming.headers.get("X-Memory-Forest-Client-IP"), "2001:db8::1");
      assert.equal(incoming.headers.has("Authorization"), false);
      assert.equal(incoming.headers.has("Cookie"), false);
      assert.deepEqual(await incoming.json(), { text: "synthetic fixture" });
      return new Response("fixture", { status: 429, headers: { "Retry-After": "2", "Cache-Control": "public" } });
    },
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "2");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Netlify-CDN-Cache-Control"), "no-store");
});

test("forwards a request without cookies through the existing Next.js guard", async t => {
  const { POST } = await import("../app/api/memory-cues/route.ts");
  netlify(t);
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const messages = JSON.parse(options.body).messages;
    assert.deepEqual(JSON.parse(messages[1].content), { text: "河边有一棵树。", turns: [] });
    return Response.json({ choices: [{
      finish_reason: "stop",
      message: { content: JSON.stringify({ cues: ["一棵树"], question: "那棵树是什么样的？" }) },
    }] });
  });
  for (const [name, value] of Object.entries({
    DEEPSEEK_API_KEY: "synthetic-mock-only-provider-credential",
    DEMO_AI_ORIGIN: origin,
    DEMO_AI_PROXY_SECRET: fixture.DEMO_AI_PROXY_SECRET,
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const incoming = request({ body: { action: "ask", text: "河边有一棵树。" } });
  assert.equal(incoming.headers.has("Cookie"), false);
  const response = await gateway(incoming, { ip: "192.0.2.8", next: () => POST(incoming) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal((await response.json()).question, "那棵树是什么样的？");
});
