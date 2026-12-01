import { requestAI } from "./memory-ai-access.js";
import { clearResonances, getAllTrees, saveResonances } from "./tree-store.js";

const consentKey = "memory-forest:resonance-consent-v1";

export function resonanceEnabled() {
  try {
    return localStorage.getItem(consentKey) === "yes";
  } catch {
    return false;
  }
}

export function createResonanceAnalysis(onChange, onError) {
  let consent = new AbortController();
  let queue = Promise.resolve();
  let nextRequest = 0;

  async function requestMatches(payload, signal) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const wait = nextRequest - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (!resonanceEnabled() || signal.aborted) return;
      nextRequest = Date.now() + 1100;
      const { response, data: result } = await requestAI(payload, signal);
      if (signal.aborted) return;
      const retryAfter = Number(response.headers.get("Retry-After"));
      if (response.status === 429 && retryAfter > 0 && retryAfter <= 2 && attempt === 0) {
        nextRequest = Date.now() + retryAfter * 1000 + 100;
        continue;
      }
      if (!response.ok || result?.status !== "ok" || !Array.isArray(result.matches)) {
        throw new Error("Resonance analysis unavailable.");
      }
      return result.matches;
    }
  }

  async function compare(story, candidates, signal) {
    const excerpt = ({ title, content }) => ({
      title: title.trim().slice(0, 180),
      content: content.trim().slice(0, 3000),
    });
    for (let start = 0; start < candidates.length; start += 4) {
      if (!resonanceEnabled() || signal.aborted) return;
      const current = new Map((await getAllTrees()).map(record => [record.id, record]));
      const unchanged = record => {
        const saved = current.get(record.id);
        return saved?.isPrivate === true && saved.title === record.title && saved.content === record.content;
      };
      if (!unchanged(story) || !resonanceEnabled() || signal.aborted) return;
      const batch = candidates.slice(start, start + 4).filter(unchanged);
      if (!batch.length) continue;
      const items = await requestMatches(
        { action: "resonate", story: excerpt(story), candidates: batch.map(excerpt) }, signal,
      );
      if (!items || !resonanceEnabled() || signal.aborted) return;
      const matches = items.filter(match => Number.isInteger(match?.candidate)
        && Number.isInteger(match.score) && match.score >= 85 && match.score <= 100
        && typeof match.theme === "string" && match.theme.trim() && match.theme.length <= 100);
      await saveResonances(story, batch, matches, signal);
      if (!signal.aborted) onChange();
    }
  }

  function analyze(id) {
    if (!resonanceEnabled()) return;
    const { signal } = consent;
    queue = queue.then(async () => {
      if (signal.aborted || !resonanceEnabled()) return;
      // Responses already have an explicit local relation and are outside automatic analysis.
      const trees = (await getAllTrees()).filter(tree => tree.isPrivate && !tree.sourceStoryId
        && tree.title.trim() && tree.content.trim());
      if (id !== undefined) {
        const story = trees.find(tree => tree.id === id);
        if (story) await compare(story, trees.filter(tree => tree.id !== id), signal);
      } else {
        for (let i = 1; i < trees.length && !signal.aborted; i++) {
          await compare(trees[i], trees.slice(0, i), signal);
        }
      }
    }).catch(() => {
      if (!signal.aborted) onError();
    });
  }

  function cancelAnalysis() {
    consent.abort();
    consent = new AbortController();
  }

  window.addEventListener("storage", event => {
    if ((event.key === null || event.key === consentKey) && !resonanceEnabled()) {
      cancelAnalysis();
      onChange();
    }
  });

  return {
    analyze,
    async setConsent(enabled) {
      if (enabled) {
        localStorage.setItem(consentKey, "yes");
        analyze();
      } else {
        localStorage.removeItem(consentKey);
        cancelAnalysis();
        try {
          await clearResonances();
        } finally {
          onChange();
        }
      }
    },
  };
}
