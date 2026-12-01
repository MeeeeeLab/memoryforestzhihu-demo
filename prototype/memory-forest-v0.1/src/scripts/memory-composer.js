import { bindCanopy } from "./leaf-writing.js";
import { bindMemoryCompanion } from "./memory-companion.js";
import { bindMemoryDrawing } from "./memory-drawing.js";
import { bindImagePicker, closeImageViewer, showMemoryImages } from "./memory-image.js";
import { getAllTrees, getDraft, saveDraft, saveTree, responseRoot, storageErrorMessage } from "./tree-store.js";

const plantingSlots = [
  { x: 195, y: 655 },
  { x: 84, y: 565 }, { x: 306, y: 565 },
  { x: 84, y: 698 }, { x: 306, y: 698 },
  { x: 195, y: 520 },
];

function nextPosition(trees, sourceStoryId) {
  const root = responseRoot(sourceStoryId);
  const neighbors = root
    ? [0, -103, 103, -168].filter(offset => root.y + offset >= 405 && root.y + offset <= 780)
      .map(offset => ({ x: root.x + (root.x < 195 ? 105 : -105), y: root.y + offset }))
    : plantingSlots;
  const occupied = [...trees.map(tree => tree.position),
    ...trees.map(tree => responseRoot(tree.sourceStoryId)).filter(Boolean)];

  const clearance = slot => occupied.reduce((nearest, position) => {
    return Math.min(nearest, Math.hypot(position.x - slot.x, position.y - slot.y));
  }, Infinity);

  return neighbors.find(slot => clearance(slot) >= (root ? 98 : 108))
    ?? neighbors.reduce((best, slot) => clearance(slot) > clearance(best) ? slot : best);
}

// Keep native editing and IME selection intact. Only the committed glyphs are
// painted a second time, at the same wrap and scroll position as the input.
function addLeafInk(field) {
  const trace = document.createElement("div");
  trace.className = "mfp-ink-trace";
  trace.setAttribute("aria-hidden", "true");
  field.after(trace);

  function clear() {
    trace.replaceChildren();
  }

  function syncScroll() {
    trace.scrollTop = field.scrollTop;
    trace.scrollLeft = field.scrollLeft;
  }

  function reveal(text) {
    clear();
    if (!text || text.length > 48 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const end = field.selectionEnd;
    const start = end - text.length;
    if (start < 0 || field.value.slice(start, end) !== text) return;
    const ink = document.createElement("span");
    ink.textContent = text;
    trace.append(field.value.slice(0, start), ink, field.value.slice(end));
    syncScroll();
    ink.addEventListener("animationend", clear, { once: true });
  }

  field.addEventListener("input", event => reveal(event.isComposing ? "" : event.data));
  field.addEventListener("compositionend", event => reveal(event.data));
  field.addEventListener("scroll", syncScroll);
  field.addEventListener("blur", clear);
}

export function createMemoryComposer(phone, onPlant) {
  const panel = phone.querySelector("#mfpComposer");
  const scroll = panel.querySelector(".mfp-compose-scroll");
  const form = panel.querySelector("#mfpWriteStep");
  const review = panel.querySelector("#mfpReviewStep");
  const preview = panel.querySelector("#mfpPreviewMemory");
  const reviewActions = panel.querySelector("#mfpReviewActions");
  const title = panel.querySelector("#mfpMemoryTitle");
  const content = panel.querySelector("#mfpMemoryContent");
  const date = panel.querySelector("#mfpMemoryDate");
  const imagePicker = bindImagePicker(panel.querySelector("#mfpMemoryImagePicker"), { onChange: () => queueDraft() });
  const drawing = bindMemoryDrawing(panel.querySelector("#mfpDrawing"), blob => {
    imagePicker.attachDrawing(blob);
    void flushDraft().catch(() => {});
  });
  const reviewDate = panel.querySelector("#mfpReviewDate");
  const reviewImages = panel.querySelector("#mfpReviewImages");
  const refreshCanopy = bindCanopy(form.querySelector(".mfp-canopy"), content, form.querySelector("#mfpCanopyHint"));
  const writeHeading = panel.querySelector("#mfpWriteHeading");
  const reviewHeading = panel.querySelector("#mfpReviewHeading");
  const status = panel.querySelector("#mfpDraftStatus");
  const announcement = panel.querySelector("#mfpDraftAnnouncement");
  const back = panel.querySelector("#mfpComposeBack");
  const edit = panel.querySelector("#mfpEditMemory");
  const plant = panel.querySelector("#mfpPlantMemory");
  const plantResult = phone.querySelector("#mfpPlantResult");
  const defaultOpener = phone.querySelector("#mfpPlant");
  const writeSource = panel.querySelector("#mfpWriteSource");
  const reviewSource = panel.querySelector("#mfpReviewSource");
  const drafts = new Map();
  let opener;
  let source;
  const forest = phone.closest(".mfp");
  const harness = forest.querySelector(".mfp-harness");
  const frame = window.frameElement?.matches(".forest-frame") ? window.frameElement : null;
  const viewportWindow = frame ? window.parent : window;
  const viewport = viewportWindow.visualViewport;
  const viewportTarget = frame ?? forest;
  const savedMessage = "草稿已保存在此浏览器，有效期 30 天。";
  const failedMessage = "草稿未能保存，文字仍保留在当前页面。";
  const compositionMessage = "请先确认或取消输入法候选词，再返回森林。";
  let background = [];
  let draftState;
  let loadVersion = 0;
  let returnSpace;
  let latestSave = Promise.resolve();
  let saveTimer;
  let composing = false;
  let planting = false;
  let previewRequested = false;
  let forestScroll;
  const companion = bindMemoryCompanion(form.querySelector("#mfpCompanion"), content, () => composing);

  function showStatus(message, announce = true) {
    if (status.textContent !== message) status.textContent = message;
    if (announce && announcement.textContent !== message) announcement.textContent = message;
  }

  function showStep(isReview) {
    const heading = isReview ? reviewHeading : writeHeading;
    form.hidden = isReview;
    review.hidden = !isReview;
    if (!isReview) showMemoryImages(reviewImages);
    preview.hidden = isReview;
    reviewActions.hidden = !isReview;
    panel.setAttribute("aria-labelledby", heading.id);
    scroll.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  function syncViewport() {
    if (!viewport) return;
    const layout = viewportWindow.document.documentElement;
    // A resize and a viewport scroll can arrive separately when the keyboard
    // closes. Clamp the old offset so the restored footer stays on screen.
    const top = Math.min(Math.max(0, viewport.offsetTop), Math.max(0, layout.clientHeight - viewport.height));
    const left = Math.min(Math.max(0, viewport.offsetLeft), Math.max(0, layout.clientWidth - viewport.width));
    for (const [name, value] of [
      ["height", viewport.height], ["width", viewport.width],
      ["top", top], ["left", left],
    ]) {
      viewportTarget.style.setProperty("--composer-" + name, value + "px");
    }
  }

  function setComposerViewport(open) {
    if (open && frame) forestScroll = { left: window.parent.scrollX, top: window.parent.scrollY };
    frame?.classList.toggle("forest-frame--writing", open);
    if (open) {
      syncViewport();
      viewport?.addEventListener("resize", syncViewport);
      viewport?.addEventListener("scroll", syncViewport);
    } else {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      for (const name of ["height", "width", "top", "left"]) {
        viewportTarget.style.removeProperty("--composer-" + name);
      }
      if (forestScroll) {
        window.parent.scrollTo(forestScroll);
        forestScroll = undefined;
      }
    }
  }

  function setBusy(busy) {
    if (busy && [back, edit, plant].includes(document.activeElement)) {
      (form.hidden ? reviewHeading : writeHeading).focus({ preventScroll: true });
    }
    back.disabled = busy;
    edit.disabled = busy;
    plant.disabled = busy;
  }

  async function open(original, trigger = defaultOpener) {
    if (!panel.hidden) return;
    source = original;
    opener = trigger;
    const sourceId = source?.id;
    if (!drafts.has(sourceId)) drafts.set(sourceId, {});
    draftState = drafts.get(sourceId);
    for (const label of [writeSource, reviewSource]) {
      label.hidden = !source;
      label.textContent = source ? "回应《" + source.title + "》" : "";
    }
    back.textContent = source ? "‹ 返回原故事" : "‹ 返回森林";
    const version = ++loadVersion;
    plantResult.textContent = "";
    returnSpace = phone.dataset.space;
    history.replaceState(history.state, "", "#write-memory-" + returnSpace + (sourceId ? "-" + sourceId : ""));
    background = [...phone.children, harness].filter(element => {
      return element instanceof HTMLElement && element !== panel && !element.inert;
    });
    background.forEach(element => { element.inert = true; });
    panel.hidden = false;
    setComposerViewport(true);
    setBusy(false);
    title.value = draftState.value?.title ?? "";
    content.value = draftState.value?.content ?? "";
    date.value = draftState.value?.occurredAt ?? "";
    imagePicker.reset(draftState.value?.images ?? []);
    refreshCanopy();
    previewRequested = composing = false;
    back.removeAttribute("aria-disabled");
    announcement.textContent = "";
    showStep(false);
    if (draftState.value) {
      showStatus(draftState.value === draftState.saved ? "已恢复上一次保存的草稿。" : "已恢复本页保留的文字。");
      if (draftState.dirty) queueDraft();
      return;
    }
    showStatus("正在读取草稿……", false);
    try {
      const stored = await getDraft(sourceId);
      // A delayed read must not replace anything entered after opening.
      if (version !== loadVersion || draftState.value || composing || title.value || content.value || date.value) return;
      draftState.value = draftState.saved = stored;
      title.value = draftState.value?.title ?? "";
      content.value = draftState.value?.content ?? "";
      date.value = draftState.value?.occurredAt ?? "";
      imagePicker.reset(draftState.value?.images ?? []);
      refreshCanopy();
      showStatus(draftState.value ? "已恢复上一次保存的草稿。" : "");
    } catch {
      if (version === loadVersion && !draftState.value) {
        showStatus("暂时无法读取已保存的草稿，可以继续书写。");
      }
    }
  }

  function close() {
    loadVersion += 1;
    previewRequested = false;
    companion.leave();
    drawing.reset();
    closeImageViewer();
    showMemoryImages(reviewImages);
    panel.hidden = true;
    setComposerViewport(false);
    background.forEach(element => { element.inert = false; });
    const forestUrl = returnSpace === "mine" ? "#my-forest" : location.pathname + location.search;
    history.replaceState(history.state, "", forestUrl);
  }

  function captureDraft() {
    const occurredAt = date.value || null;
    const images = imagePicker.images;
    const imageKey = images.map(entry => entry.id).join(",");
    const previousKey = draftState.value?.imageKey ?? draftState.saved?.imageKey ?? "";
    const imagesDirty = imageKey !== previousKey;
    if ((!draftState.value && !title.value && !content.value && !occurredAt && !images.length)
        || (draftState.value?.title === title.value && draftState.value?.content === content.value
            && (draftState.value?.occurredAt ?? null) === occurredAt
            && previousKey === imageKey)) return false;
    const identity = draftState.value ?? {
      treeId: Array.from(crypto.getRandomValues(new Uint32Array(4)),
        part => part.toString(16).padStart(8, "0")).join(""),
      appearanceSeed: crypto.getRandomValues(new Uint32Array(1))[0] || 1,
    };
    draftState.value = {
      ...identity,
      sourceStoryId: source?.id,
      title: title.value,
      content: content.value,
      occurredAt,
      images: imagesDirty ? images : (draftState.value?.images ?? []),
      imageKey,
    };
    draftState.dirty = true;
    return true;
  }

  function cancelSaveTimer() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }

  function flushDraft() {
    cancelSaveTimer();
    if (composing || !draftState.dirty) return latestSave;
    const state = draftState;
    const snapshot = state.value;
    state.dirty = false;
    latestSave = latestSave.catch(() => {}).then(() => saveDraft(snapshot, {
      imagesChanged: snapshot.imageKey !== (state.saved?.imageKey ?? ""),
    }));
    latestSave.then(() => {
      state.saved = snapshot;
      if (draftState === state && state.value === snapshot && !plant.disabled) reportDraftStatus(savedMessage);
    }, () => {
      if (state.value === snapshot) {
        state.dirty = true;
        if (draftState === state && !plant.disabled) reportDraftStatus(failedMessage);
      }
    });
    return latestSave;
  }

  function reportDraftStatus(message) {
    if (panel.hidden) plantResult.textContent = message;
    else showStatus(message);
  }

  function queueDraft() {
    if (composing) return;
    const changed = captureDraft();
    if (!draftState.dirty || (!changed && saveTimer !== undefined)) return;
    showStatus("草稿待保存……", false);
    cancelSaveTimer();
    saveTimer = setTimeout(flushDraft, 360);
  }

  addLeafInk(title);
  addLeafInk(content);
  document.addEventListener("keydown", event => {
    if (panel.hidden || document.querySelector(".mfp-image-viewer[open]")
        || event.defaultPrevented || event.key !== "Tab"
        || event.altKey || event.ctrlKey || event.metaKey) return;
    const heading = form.hidden ? reviewHeading : writeHeading;
    const controls = [...panel.querySelectorAll("button, input, textarea, [tabindex]")]
      .filter(control => control.tabIndex >= 0 && !control.matches(":disabled")
        && control.getAttribute("aria-disabled") !== "true"
        && !control.closest("[hidden], [inert]") && control.getClientRects().length
        && getComputedStyle(control).visibility === "visible");
    const ordered = event.shiftKey ? controls.reverse() : controls;
    const active = document.activeElement;
    const index = ordered.indexOf(active);
    const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    const next = index >= 0
      ? ordered[(index + 1) % ordered.length]
      : panel.contains(active) && ordered.find(control => active.compareDocumentPosition(control) & direction);
    event.preventDefault();
    (next || ordered[0] || heading).focus();
  });
  form.addEventListener("compositionstart", () => {
    composing = true;
    back.setAttribute("aria-disabled", "true");
    cancelSaveTimer();
  });
  form.addEventListener("compositionend", () => {
    composing = false;
    back.removeAttribute("aria-disabled");
    queueDraft();
    if (status.textContent === compositionMessage) showStatus("可以继续书写或返回森林。");
    if (previewRequested) queueMicrotask(() => {
      if (!panel.hidden && previewRequested && !composing) showPreview();
    });
  });
  form.addEventListener("input", event => {
    if (!event.isComposing && event.inputType !== "insertCompositionText") queueDraft();
  });
  date.addEventListener("change", queueDraft);

  function blurInput() {
    const active = document.activeElement;
    if (form.contains(active) && active.matches("input, textarea")) active.blur();
  }

  function showPreview() {
    previewRequested = false;
    const images = imagePicker.images;
    if (drawing.saving) {
      showStatus("正在准备画作，请稍候再预览。");
      return;
    }
    if (!title.value.trim() || (!content.value.trim() && !images.some(entry => entry.kind === "drawing"))) {
      showStatus("请填写标题，并写下正文或保存一幅画作。");
      (title.value.trim() ? content : title).focus();
      return;
    }
    if (imagePicker.loading) {
      showStatus("图片还在读取。请稍候，或移除图片后继续。");
      return;
    }
    blurInput();
    captureDraft();
    flushDraft();
    panel.querySelector("#mfpReviewTitle").textContent = draftState.value.title;
    const reviewContent = panel.querySelector("#mfpReviewContent");
    reviewContent.textContent = draftState.value.content;
    reviewContent.hidden = !draftState.value.content.trim();
    reviewDate.hidden = !draftState.value.occurredAt;
    reviewDate.textContent = draftState.value.occurredAt ? "回忆发生于 " + draftState.value.occurredAt : "";
    showMemoryImages(reviewImages, images, { thumbnail: true });
    showStep(true);
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (composing) {
      previewRequested = true;
      blurInput();
      if (composing) showStatus("请先确认输入法候选词，再预览回忆。");
      return;
    }
    showPreview();
  });
  edit.addEventListener("click", () => showStep(false));

  back.addEventListener("click", () => {
    if (drawing.saving) {
      showStatus("正在准备画作，请稍候。");
      return;
    }
    if (composing) {
      showStatus(compositionMessage);
      return;
    }
    blurInput();
    captureDraft();
    if (draftState.value && draftState.value !== draftState.saved) {
      plantResult.textContent = "正在保存草稿。可重新打开继续书写。";
      flushDraft();
    }
    close();
    opener.focus({ preventScroll: true });
  });

  plant.addEventListener("click", async () => {
    if (planting || plant.disabled || review.hidden) return;
    planting = true;
    setBusy(true);
    const images = imagePicker.images;
    const hasDrawing = images.some(entry => entry.kind === "drawing");
    showStatus("正在保存草稿……");
    let tree;
    try {
      captureDraft();
      await flushDraft().catch(() => {});
      if (images.length) showStatus("正在写入照片和画作，请稍候……");
      const memory = {
        id: draftState.value.treeId,
        title: draftState.value.title,
        content: draftState.value.content,
        occurredAt: draftState.value.occurredAt,
        position: nextPosition(await getAllTrees(), draftState.value.sourceStoryId),
        sourceStoryId: draftState.value.sourceStoryId,
        appearanceSeed: draftState.value.appearanceSeed,
        isPrivate: true,
        images,
      };
      showStatus("正在等待保存事务完成……");
      tree = await saveTree(memory, { completeDraft: true });
    } catch (error) {
      planting = false;
      const retained = hasDrawing
        ? " 画作和文字仍保留，可重试，或移除画作后补写正文。"
        : " 文字和照片草稿仍保留，可重试或移除照片后再种树。";
      showStatus(storageErrorMessage(error) + retained);
      setBusy(false);
      return;
    }
    draftState.value = draftState.saved = undefined;
    draftState.dirty = false;
    planting = false;
    companion.reset();
    imagePicker.reset();
    showStatus("");
    close();
    await onPlant(tree.id);
    plantResult.textContent = "回忆树已种下。";
  });

  return { open };
}
