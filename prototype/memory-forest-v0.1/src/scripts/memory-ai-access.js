export async function requestAI(payload, signal) {
  if (signal.aborted) throw signal.reason;
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 18000);
  try {
    const response = await fetch("/api/memory-cues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
      cache: "no-store",
      signal: request.signal,
    });
    return { response, data: response.ok ? await response.json() : null };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
