import { requestAI } from "./memory-ai-access.js";

const recentTurns = 4;
const contextTurns = 12;
const unavailable = "AI 陪伴暂时不可用。你可以继续编辑和种树。";

export function bindMemoryCompanion(section, content, isComposing) {
  const start = section.querySelector("[data-companion-start]");
  const status = section.querySelector("[data-companion-status]");
  const cuePanel = section.querySelector("[data-companion-cues]");
  const cueList = cuePanel.querySelector("ul");
  const turn = section.querySelector("[data-companion-turn]");
  const questionLabel = turn.querySelector("#mfpCompanionQuestion");
  const answer = turn.querySelector("textarea");
  const stop = section.querySelector("[data-companion-stop]");
  const turns = [];
  let cues = [];
  let source = "";
  let question = null;
  let pending;

  function showCues(items) {
    cues = items.filter(cue => typeof cue?.text === "string" && cue.text
      && Number.isInteger(cue.start) && cue.start >= 0 && Number.isInteger(cue.end)
      && content.value.slice(cue.start, cue.end) === cue.text);
    cueList.replaceChildren(...cues.map(cue => {
      const item = document.createElement("li");
      item.textContent = cue.text;
      return item;
    }));
    cuePanel.hidden = !cues.length;
  }

  function finish(message, canContinue = false) {
    const restoreFocus = section.contains(document.activeElement);
    pending?.abort();
    pending = undefined;
    question = null;
    questionLabel.textContent = answer.value = "";
    turn.hidden = stop.hidden = true;
    status.textContent = message;
    start.hidden = !canContinue;
    if (restoreFocus) status.focus();
  }

  function discardOutdated() {
    turns.length = 0;
    start.textContent = "再次邀请 AI";
    finish("正文已修改，旧的陪伴已结束。可以重新邀请 AI 或继续预览。", true);
  }

  async function ask() {
    if (isComposing()) {
      status.textContent = "请先确认输入法候选词，再继续陪伴。";
      return;
    }
    const text = content.value;
    if (!text.trim()) {
      status.textContent = "先写下一点回忆，再邀请 AI。";
      return;
    }
    const end = text.trimEnd().length;
    let offset = Math.max(0, end - 6000);
    if (/[\uDC00-\uDFFF]/.test(text.charAt(offset))) offset += 1;
    const excerpt = text.slice(offset, end);

    if (section.contains(document.activeElement)) status.focus();
    start.hidden = turn.hidden = true;
    stop.hidden = false;
    status.textContent = "正在寻找回忆里的线索……";
    source = text;
    const controller = new AbortController();
    pending = controller;

    try {
      const { response, data: result } = await requestAI({ action: "ask", text: excerpt, turns }, controller.signal);
      if (pending !== controller) return;
      if (content.value !== text) {
        discardOutdated();
        return;
      }
      if (response.status === 429) {
        finish("陪伴请求较密。稍等片刻可以继续，或直接预览。", true);
        start.textContent = "继续陪伴";
        return;
      }
      if (!response.ok) {
        finish(unavailable);
        return;
      }
      if (result?.status !== "ok" || !Array.isArray(result.cues)
          || (result.question !== null && (typeof result.question !== "string" || !result.question.trim()))) {
        finish(unavailable);
        return;
      }

      pending = undefined;
      showCues(result.cues.filter(cue => Number.isInteger(cue?.start) && Number.isInteger(cue.end))
        .map(cue => ({ ...cue, start: cue.start + offset, end: cue.end + offset })));
      if (result.question && !cues.length) {
        finish(unavailable);
        return;
      }
      if (!result.question) {
        finish("陪伴已结束。你可以继续编辑和预览。");
        return;
      }
      question = questionLabel.textContent = result.question;
      turn.hidden = false;
      status.textContent = result.acknowledgment
        ? "谢谢你补充这个细节。"
        : "";
      if (section.contains(document.activeElement)) questionLabel.focus();
    } catch {
      if (pending === controller) finish(unavailable, true);
    }
  }

  function advance(value, addToStory = false) {
    if (!question) return;
    if (isComposing()) {
      status.textContent = "请先确认输入法候选词，再继续陪伴。";
      return;
    }
    if (value !== null && (!value.trim() || value.length > answer.maxLength)) {
      status.textContent = "请写下想加入正文的细节，或跳过这题。";
      answer.focus();
      return;
    }

    turns.push({ question, answer: value });
    if (turns.length > contextTurns) turns.shift();
    if (turns.length > recentTurns) turns[turns.length - recentTurns - 1].answer = null;
    question = null;
    answer.value = "";
    if (value !== null && addToStory) {
      content.value += "\n\n" + value;
      content.dispatchEvent(new Event("input", { bubbles: true }));
    }
    void ask();
  }

  function onEdit(event) {
    if (event.isComposing || event.inputType === "insertCompositionText") return;
    showCues(cues);
    if ((question || pending) && content.value !== source) {
      discardOutdated();
    }
  }

  start.addEventListener("click", ask);
  turn.querySelector("[data-companion-answer]").addEventListener("click", () => advance(answer.value, true));
  turn.querySelector("[data-companion-context]").addEventListener("click", () => advance(answer.value));
  turn.querySelector("[data-companion-skip]").addEventListener("click", () => advance(null));
  stop.addEventListener("click", () => finish("陪伴已结束。你可以继续编辑和预览。"));
  content.addEventListener("input", onEdit);
  content.addEventListener("compositionend", onEdit);

  return {
    leave() {
      if (!stop.hidden) finish("陪伴已结束。你可以继续编辑和预览。");
    },
    reset() {
      finish("");
      turns.length = 0;
      showCues([]);
      start.hidden = false;
      start.textContent = "请 AI 陪我回想";
    },
  };
}
