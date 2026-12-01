const noStore = {
  "Cache-Control": "private, no-store",
  "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
};

export const config = {
  path: "/api/memory-cues",
  onError: "fail",
  rateLimit: {
    windowLimit: 60,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};

function json(body, status, headers = {}) {
  return Response.json(body, { status, headers: { ...noStore, ...headers } });
}

function expectedOrigin(url) {
  const origin = Netlify.env.get("DEMO_AI_ORIGIN");
  const parsed = origin && URL.canParse(origin) ? new URL(origin) : null;
  return parsed?.protocol === "https:" && parsed.origin === origin && url.origin === origin ? origin : null;
}

function ipAddress(ip) {
  if (typeof ip !== "string") return null;
  if (ip.includes(":")) {
    if (!/^[a-f0-9:.]+$/i.test(ip)) return null;
    const address = "http://[" + ip + "]/";
    return URL.canParse(address) ? new URL(address).hostname.slice(1, -1) : null;
  }
  const octets = ip.split(".");
  return octets.length === 4 && octets.every(part => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
    ? ip : null;
}

export default async function memoryForestAI(request, context) {
  const url = new URL(request.url);
  if (url.pathname !== config.path) return json({ status: "not_found" }, 404);
  if (request.method !== "POST") return json({ status: "method_not_allowed" }, 405, { Allow: "POST" });

  const siteOrigin = expectedOrigin(url);
  if (!siteOrigin || request.headers.get("Origin") !== siteOrigin) {
    return json({ status: "access_denied" }, 403);
  }

  const proxyProof = Netlify.env.get("DEMO_AI_PROXY_SECRET") ?? "";
  const client = ipAddress(context.ip);
  if (!client || !/^[0-9a-f]{64}$/.test(proxyProof)) return json({ status: "access_denied" }, 403);
  // Netlify forwards mutations on the original request. context.next() takes options.
  request.headers.set("X-Memory-Forest-AI-Proxy", proxyProof);
  request.headers.set("X-Memory-Forest-Client-IP", client);
  request.headers.delete("Authorization");
  request.headers.delete("Cookie");
  const upstream = await context.next();
  const headers = new Headers(upstream.headers);
  for (const [name, value] of Object.entries(noStore)) headers.set(name, value);
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}
