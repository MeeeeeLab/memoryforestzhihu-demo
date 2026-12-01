import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../app/api/memory-cues/route.ts";

const mockKey = "mf011-mock-key-for-tests";
const proxyProof = "af".repeat(32);
const reviewOrigin = "https://review.example.test";
const proxyHeaders = {
  Origin: reviewOrigin,
  "X-Memory-Forest-AI-Proxy": proxyProof,
  "X-Memory-Forest-Client-IP": "192.0.2.5",
};
const memory = "  🌿 河岸吹来晚风，外婆在老屋里摇蒲扇。\n";
const ask = { action: "ask", text: memory };
const completion = { cues: ["蒲扇", "晚风"], question: "那阵晚风吹过来时，你还记得什么？" };

let clock = Date.now();
function useKey(t, key = mockKey, advanceClock = true) {
  t.mock.method(Date, "now", () => advanceClock ? clock += 60_000 : clock);
  const settings = {
    DEEPSEEK_API_KEY: key,
    DEMO_AI_PROXY_SECRET: proxyProof,
    DEMO_AI_ORIGIN: reviewOrigin,
  };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
    process.env[name] = value;
  }
}

function request(body, headers = proxyHeaders) {
  return POST(new Request(reviewOrigin + "/api/memory-cues", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  }));
}

function providerReply(output, finishReason = "stop") {
  return Response.json({
    choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(output) } }],
  });
}

async function expectUnavailable(reply, reason) {
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await reply.json(), {
    status: "unavailable", reason, cues: [], question: null, acknowledgment: null,
  });
}

test("提取有原文位置的线索，按出现顺序返回", async t => {
  useKey(t);
  t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const reply = await request(ask);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("Cache-Control"), "no-store");
  const result = await reply.json();
  assert.equal(result.status, "ok");
  assert.equal(result.question, completion.question);
  assert.equal(result.acknowledgment, null);
  assert.deepEqual(result.cues, ["晚风", "蒲扇"].map(text => {
    const start = memory.indexOf(text);
    return { text, start, end: start + text.length };
  }));
  for (const cue of result.cues) assert.equal(memory.slice(cue.start, cue.end), cue.text);
});

test("拒绝原文没有的线索，即使它出现在上一轮回答", async t => {
  useKey(t);
  t.mock.method(globalThis, "fetch", async () =>
    providerReply({ ...completion, cues: ["晚风", "海边"] }));
  const reply = await request({
    ...ask,
    turns: [{ question: "同一时期你还记得哪个地方？", answer: "海边" }],
  });
  await expectUnavailable(reply, "invalid_response");
});

test("不接受多个追问或缺少线索的追问", async t => {
  useKey(t);
  let output;
  t.mock.method(globalThis, "fetch", async () => providerReply(output));
  for (const question of ["风从哪里来？谁在一起？", ["风从哪里来？", "谁在一起？"]]) {
    output = { ...completion, question };
    await expectUnavailable(await request(ask), "invalid_response");
  }
  output = { ...completion, cues: [] };
  await expectUnavailable(await request(ask), "invalid_response");

  output = { cues: ["晚风"], question: null };
  const result = await (await request(ask)).json();
  assert.equal(result.status, "ok");
  assert.equal(result.question, null);
});

test("跳过是正常状态，不触发上游调用", async t => {
  useKey(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const reply = await request({ action: "skip" });
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), {
    status: "skipped", cues: [], question: null, acknowledgment: null,
  });
  assert.equal(fetch.mock.callCount(), 0);
});

test("超时取消上游请求并返回可继续的状态", async t => {
  useKey(t);
  t.mock.method(AbortSignal, "timeout", timeout => {
    assert.equal(timeout, 15_000);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 5);
    return controller.signal;
  });
  let canceled = false;
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => {
      canceled = true;
      reject(signal.reason);
    }, { once: true });
  }));
  await expectUnavailable(await request(ask), "timeout");
  assert.equal(canceled, true);
});

test("上游 HTTP 错误和网络错误均降级", async t => {
  useKey(t);
  let attempt = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (attempt++ === 0) return new Response("internal provider detail", { status: 503 });
    throw new TypeError("network failed");
  });
  await expectUnavailable(await request(ask), "upstream_error");
  await expectUnavailable(await request(ask), "upstream_error");
});

test("拒绝异常上游格式，包括无效 JSON、缺字段和过量线索", async t => {
  useKey(t);
  const replies = [
    new Response("{broken", { status: 200 }),
    Response.json({ choices: [] }),
    Response.json({ choices: [{ finish_reason: "stop", message: { content: "不是 JSON" } }] }),
    providerReply({ cues: ["晚风"] }),
    providerReply({ ...completion, cues: ["河岸", "晚风", "外婆", "蒲扇"] }),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (let i = 0; i < 5; i++) {
    await expectUnavailable(await request(ask), "invalid_response");
  }
});

test("原始正文原样发送，模型返回的改写字段不会进入响应", async t => {
  useKey(t);
  const input = { ...ask };
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const context = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.equal(context.text, memory);
    return Response.json({
      id: "upstream-response",
      choices: [{
        finish_reason: "stop",
        message: {
          content: JSON.stringify({ ...completion, text: "改写版", rewrittenMemory: "另一个故事" }),
          reasoning_content: "上游推理字段",
        },
      }],
    });
  });
  const result = await (await request(input)).json();
  assert.deepEqual(Object.keys(result).sort(), ["acknowledgment", "cues", "question", "status"]);
  assert.equal(input.text, memory);
});

test("服务端密钥只用于固定上游鉴权，API 响应不会带出密钥", async t => {
  useKey(t);
  let output = completion;
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(options.headers.Authorization, `Bearer ${mockKey}`);
    assert.doesNotMatch(options.body, new RegExp(mockKey));
    assert.equal(JSON.parse(options.body).model, "deepseek-flash");
    return providerReply(output);
  });
  const result = await (await request(ask)).text();
  assert.equal(JSON.parse(result).status, "ok");
  assert.doesNotMatch(result, new RegExp(mockKey));

  output = { ...completion, question: `你还记得 ${mockKey} 吗？` };
  await expectUnavailable(await request(ask), "invalid_response");
  assert.equal(fetch.mock.callCount(), 2);
});

test("连续八次提问并压缩较早的问答", async t => {
  useKey(t);
  const turns = [];
  const contexts = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    contexts.push(JSON.parse(JSON.parse(options.body).messages[1].content));
    return providerReply(completion);
  });
  for (let i = 0; i <= 8; i++) {
    const response = await (await request({ ...ask, turns })).json();
    assert.equal(response.status, "ok");
    assert.equal(response.question, completion.question);
    if (i < 8) turns.push({ question: `第${i + 1}次还记得什么？`, answer: i === 3 ? null : `细节${i + 1}` });
  }
  assert.deepEqual(contexts[3].turns, turns.slice(0, 3));
  assert.deepEqual(contexts[8].turns, turns.slice(-4));
  assert.deepEqual(contexts[8].earlierQuestions, turns.slice(0, 4).map(turn => turn.question));
  assert.ok(!JSON.stringify(contexts[8]).includes("细节1"));
});

test("频率过高时返回可重试状态，等待后可继续", async t => {
  clock += 60_000;
  useKey(t, mockKey, false);
  const upstream = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  assert.equal((await request(ask)).status, 200);
  const limited = await request(ask, { ...proxyHeaders, "X-Forwarded-For": "192.0.2.99" });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "1");
  assert.equal(limited.headers.get("Cache-Control"), "no-store");
  assert.equal(upstream.mock.callCount(), 1);
  clock += 1000;
  await request(ask);
  assert.equal(upstream.mock.callCount(), 2);
});

const resonance = {
  action: "resonate",
  story: { title: "山顶", content: "小时候爸爸牵着我走到山顶。" },
  candidates: [
    { title: "毕业的旅程", content: "毕业以后，我和父亲坐火车去了边境。" },
    { title: "屏幕", content: "我在火车上修屏幕，这份工作让我头疼。" },
    { title: "柚子茶", content: "舍友给我沏了一杯柚子茶。" },
  ],
};

test("共鸣 Mock 保留有双边原文依据的不同表达，过滤弱相关和无依据关系", async t => {
  useKey(t);
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const context = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.deepEqual(context, { story: resonance.story, candidates: resonance.candidates });
    return providerReply({ matches: [
      { candidate: 0, score: 92, theme: "与父亲一起出发的时光", leftQuote: "爸爸牵着我", rightQuote: "我和父亲坐火车" },
      { candidate: 1, score: 40, theme: "普通词语重合", leftQuote: "走到山顶", rightQuote: "火车" },
      { candidate: 2, score: 90, theme: "无依据", leftQuote: "一起旅行", rightQuote: "柚子茶" },
    ] });
  });
  assert.deepEqual(await (await request(resonance)).json(), {
    status: "ok", matches: [{ candidate: 0, score: 92, theme: "与父亲一起出发的时光" }],
  });
});

test("无关故事的空共鸣结果可正常返回", async t => {
  useKey(t);
  t.mock.method(globalThis, "fetch", async () => providerReply({ matches: [] }));
  assert.deepEqual(await (await request(resonance)).json(), { status: "ok", matches: [] });
});

test("缺少服务端密钥时降级，输入异常时返回 400", async t => {
  useKey(t, "");
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  await expectUnavailable(await request(ask), "not_configured");
  for (const invalid of [null, { action: "ask", text: "  " }, { ...ask, text: "x".repeat(6001) }]) {
    const reply = await request(invalid);
    assert.equal(reply.status, 400);
    assert.equal(reply.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await reply.json(), { status: "invalid_request" });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("关闭 Thinking，使用 JSON Output 和 800 tokens", async t => {
  useKey(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const result = await (await request(ask)).json();
  assert.equal(result.status, "ok");
  const body = JSON.parse(fetch.mock.calls[0].arguments[1].body);
  assert.equal(body.model, "deepseek-flash");
  assert.deepEqual(body.thinking, { type: "disabled" });
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.equal(body.max_tokens, 800);
  const system = body.messages.find(message => message.role === "system").content;
  assert.match(system, /只输出有效的 JSON 对象/);
  const example = JSON.parse(system.match(/^格式示例：(.+)$/m)[1]);
  assert.ok(Array.isArray(example.cues));
  assert.equal(typeof example.question, "string");
});

test("截断、内容过滤、工具调用或缺失 finish_reason 均降级", async t => {
  useKey(t);
  const replies = ["length", "content_filter", "tool_calls"].map(reason => providerReply(completion, reason));
  replies.push(Response.json({ choices: [{ message: { content: JSON.stringify(completion) } }] }));
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (let i = 0; i < 4; i++) await expectUnavailable(await request(ask), "invalid_response");
});

test("空白或缺失 content 不使用 reasoning_content 代替", async t => {
  useKey(t);
  const messages = [{ content: "" }, { content: " \n\t " }, {}];
  t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{
      finish_reason: "stop",
      message: { ...messages.shift(), reasoning_content: JSON.stringify(completion) },
    }],
  }));
  for (let i = 0; i < 3; i++) await expectUnavailable(await request(ask), "invalid_response");
});

test("缺失 answer 时向上游传递 null", async t => {
  useKey(t);
  const turn = { question: "你记得当时的声音吗？" };
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const result = await (await request({ ...ask, turns: [turn] })).json();
  assert.equal(result.status, "ok");
  assert.equal(result.acknowledgment, null);
  const { messages } = JSON.parse(fetch.mock.calls[0].arguments[1].body);
  assert.deepEqual(JSON.parse(messages[1].content).turns, [{ ...turn, answer: null }]);
});

test("拒绝非法或超长 answer", async t => {
  useKey(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const turn = { question: "你记得当时的声音吗？" };
  const invalidTurns = [false, 42, {}, [], " ", "字".repeat(1001)]
    .map(answer => [{ ...turn, answer }]);
  for (const turns of invalidTurns) {
    const reply = await request({ ...ask, turns });
    assert.equal(reply.status, 400);
    assert.equal(reply.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await reply.json(), { status: "invalid_request" });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("声明超大请求体时不读取正文或调用上游", async t => {
  useKey(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  let reads = 0;
  const body = new ReadableStream({ pull(controller) {
    reads++;
    controller.error(new Error("超限请求不应读取正文"));
  } }, { highWaterMark: 0 });
  const reply = await POST(new Request("http://localhost/api/memory-cues", {
    method: "POST", body, duplex: "half", headers: { ...proxyHeaders, "Content-Length": "65537" },
  }));
  assert.equal(reply.status, 413);
  assert.equal(reply.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await reply.json(), { status: "request_too_large" });
  assert.equal(reads, 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("按实际 UTF-8 字节限制流式请求体，允许恰好 64 KiB", async t => {
  useKey(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const url = "http://localhost/api/memory-cues";
  const boundary = JSON.stringify({ action: "skip" }).padEnd(65536, " ");
  const accepted = await POST(new Request(url, { method: "POST", body: boundary, headers: proxyHeaders }));
  assert.equal((await accepted.json()).status, "skipped");

  const encoder = new TextEncoder();
  for (const headers of [{}, { "Content-Length": "2" }]) {
    let reads = 0;
    let canceled = false;
    const chunk = encoder.encode("字".repeat(16384));
    const body = new ReadableStream({
      pull(controller) {
        reads++;
        if (reads > 2) controller.error(new Error("超限后不应继续读取"));
        else controller.enqueue(chunk);
      },
      cancel() { canceled = true; },
    }, { highWaterMark: 0 });
    const rejected = await POST(new Request(url, { method: "POST", body, duplex: "half", headers: { ...proxyHeaders, ...headers } }));
    assert.equal(rejected.status, 413);
    assert.equal(rejected.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await rejected.json(), { status: "request_too_large" });
    assert.equal(reads, 2);
    assert.equal(canceled, true);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("缺少可信代理配置时禁止带密钥访问", async t => {
  useKey(t);
  delete process.env.DEMO_AI_PROXY_SECRET;
  const upstream = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const response = await request(ask);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(upstream.mock.callCount(), 0);
});

test("评审服务拒绝外部明文来源", async t => {
  useKey(t);
  const origin = "http://review.example.test";
  process.env.DEMO_AI_ORIGIN = origin;
  const upstream = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  const response = await request(ask, { ...proxyHeaders, Origin: origin });
  assert.equal(response.status, 403);
  assert.equal(upstream.mock.callCount(), 0);
});

test("代理证明、来源或地址无效时，不读取正文也不访问上游", async t => {
  useKey(t);
  const upstream = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  for (const headers of [
    {},
    { ...proxyHeaders, Origin: "https://another.example.test" },
    { ...proxyHeaders, "X-Memory-Forest-AI-Proxy": "ac".repeat(32) },
    { ...proxyHeaders, "X-Memory-Forest-Client-IP": "192.0.2.5, 192.0.2.6" },
  ]) {
    let reads = 0;
    const body = new ReadableStream({ pull(controller) { reads++; controller.close(); } }, { highWaterMark: 0 });
    const response = await POST(new Request(reviewOrigin + "/api/memory-cues", {
      method: "POST", body, headers, duplex: "half",
    }));
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { status: "access_denied" });
    assert.equal(reads, 0);
    assert.equal(upstream.mock.callCount(), 0);
  }
});

test("四个在途上游请求占满后限流，完成后释放并发名额", async t => {
  useKey(t);
  const pending = [];
  let fill;
  const filled = new Promise(resolve => { fill = resolve; });
  let hold = true;
  const upstream = t.mock.method(globalThis, "fetch", () => hold ? new Promise(resolve => {
    pending.push(resolve);
    if (pending.length === 4) fill();
  }) : Promise.resolve(providerReply(completion)));
  const active = Array.from({ length: 4 }, (_, i) =>
    request(ask, { ...proxyHeaders, "X-Memory-Forest-Client-IP": "192.0.2." + (i + 10) }));
  await filled;
  try {
    const limited = await request(ask);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("Retry-After"), "2");
    assert.equal(upstream.mock.callCount(), 4);
  } finally {
    for (const release of pending) release(providerReply(completion));
    await Promise.all(active);
  }
  hold = false;
  assert.equal((await request(ask)).status, 200);
});

test("不同可信地址共享单进程每分钟请求预算", async t => {
  clock += 60_000;
  useKey(t, mockKey, false);
  const upstream = t.mock.method(globalThis, "fetch", async () => providerReply(completion));
  for (let index = 1; index <= 60; index++) {
    const response = await request(ask, { ...proxyHeaders, "X-Memory-Forest-Client-IP": "192.0.2." + index });
    assert.equal(response.status, 200);
  }
  assert.equal((await request(ask, { ...proxyHeaders, "X-Memory-Forest-Client-IP": "192.0.2.61" })).status, 429);
  assert.equal(upstream.mock.callCount(), 60);
});
