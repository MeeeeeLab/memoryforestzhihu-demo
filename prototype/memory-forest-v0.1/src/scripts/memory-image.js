import { imageLimits, makeImageId, normalizeImages, validateImages } from "./tree-store.js";

const allowedTypes = new Set(imageLimits.types);
const heicTypes = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
const maxFullEdge = 2048;
const maxThumbEdge = 400;
const galleryCleanups = new WeakMap();
let viewer;

function viewerStep(delta) {
  if (!viewer || viewer.list.length < 2) return;
  viewer.index = (viewer.index + delta + viewer.list.length) % viewer.list.length;
  viewerRender();
}

function viewerRender() {
  if (!viewer) return;
  if (viewer.url) URL.revokeObjectURL(viewer.url);
  const entry = viewer.list[viewer.index];
  const drawing = entry.kind === "drawing";
  viewer.url = URL.createObjectURL(entry.blob);
  viewer.image.src = viewer.url;
  viewer.image.alt = drawing ? "完整画作" : `第 ${viewer.index + 1} 张完整照片`;
  viewer.root.setAttribute("aria-label", drawing ? "画作查看" : "照片查看");
  viewer.close.setAttribute("aria-label", drawing ? "关闭画作查看" : "关闭照片查看");
  viewer.counter.textContent = `${viewer.index + 1} / ${viewer.list.length}`;
  viewer.previous.disabled = viewer.list.length < 2;
  viewer.next.disabled = viewer.list.length < 2;
}

function viewerClose() {
  if (!viewer?.root.open) return;
  viewer.root.close();
  document.body.style.overflow = viewer.previousOverflow;
  if (viewer.url) URL.revokeObjectURL(viewer.url);
  viewer.url = null;
  viewer.image.removeAttribute("src");
  viewer.list = [];
}

function ensureViewer() {
  if (viewer) return viewer;
  const root = document.createElement("dialog");
  root.className = "mfp-image-viewer";
  root.setAttribute("aria-label", "照片查看");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "mfp-viewer-close";
  close.textContent = "关闭";
  close.setAttribute("aria-label", "关闭照片查看");
  const previous = document.createElement("button");
  previous.type = "button";
  previous.className = "mfp-viewer-nav mfp-viewer-prev";
  previous.textContent = "上一张";
  const image = document.createElement("img");
  image.className = "mfp-viewer-image";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "mfp-viewer-nav mfp-viewer-next";
  next.textContent = "下一张";
  const counter = document.createElement("span");
  counter.className = "mfp-viewer-counter";
  root.append(close, previous, image, next, counter);
  document.body.append(root);
  close.addEventListener("click", viewerClose);
  previous.addEventListener("click", () => viewerStep(-1));
  next.addEventListener("click", () => viewerStep(1));
  root.addEventListener("click", event => { if (event.target === root) viewerClose(); });
  root.addEventListener("cancel", event => {
    event.preventDefault();
    viewerClose();
  });
  root.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") viewerStep(-1);
    else if (event.key === "ArrowRight") viewerStep(1);
  });
  viewer = { root, close, previous, image, next, counter, list: [], index: 0, url: null, previousOverflow: "" };
  return viewer;
}

export function openImageViewer(images, index = 0) {
  const state = ensureViewer();
  state.list = normalizeImages(images);
  if (!state.list.length) return;
  state.index = Math.max(0, Math.min(index, state.list.length - 1));
  if (!state.root.open) {
    state.previousOverflow = document.body.style.overflow;
    state.root.showModal();
    document.body.style.overflow = "hidden";
  }
  viewerRender();
  state.close.focus();
}

export function closeImageViewer() {
  viewerClose();
}

function paint(container, images, buildItem, { thumbnail = false } = {}) {
  if (!container) return () => {};
  galleryCleanups.get(container)?.();
  const list = normalizeImages(images);
  const fragment = document.createDocumentFragment();
  const urls = [];
  for (const [index, entry] of list.entries()) {
    const drawing = entry.kind === "drawing";
    const useThumb = thumbnail && entry.thumb instanceof Blob && entry.thumb.size > 0;
    const url = URL.createObjectURL(useThumb ? entry.thumb : entry.blob);
    urls.push(url);
    const image = document.createElement("img");
    image.className = "mfp-memory-image";
    image.alt = drawing ? "回忆画作" : `回忆照片 ${index + 1}`;
    image.src = url;
    let item = image;
    if (thumbnail) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mfp-image-open";
      button.setAttribute("aria-label", drawing ? "查看画作" : "查看第 " + (index + 1) + " 张照片");
      image.alt = "";
      button.append(image);
      if (drawing) {
        button.dataset.mediaKind = "drawing";
        const caption = document.createElement("span");
        caption.textContent = "随心画";
        button.append(caption);
      }
      button.addEventListener("click", () => {
        button.focus({ preventScroll: true });
        openImageViewer(list, index);
      });
      item = button;
    }
    fragment.append(buildItem ? buildItem(entry, index, item) : item);
  }
  container.replaceChildren(fragment);
  container.hidden = !list.length;

  const cleanup = () => {
    urls.forEach(url => URL.revokeObjectURL(url));
  };
  galleryCleanups.set(container, cleanup);
  return cleanup;
}

export function showMemoryImages(container, images, options) {
  return paint(container, images, undefined, options);
}

export function showMemoryImage(element, image) {
  if (!(element instanceof HTMLImageElement)) return showMemoryImages(element, image);
  const previous = element.getAttribute("src");
  const first = Array.isArray(image) ? image[0] : image;
  const blob = first instanceof Blob ? first : first?.blob;
  if (blob) element.src = URL.createObjectURL(blob);
  else element.removeAttribute("src");
  element.hidden = !blob;
  if (previous) URL.revokeObjectURL(previous);
}

async function loadSource(source) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
      return { image: bitmap, release: () => bitmap.close?.() };
    } catch {
      // Fall back to an Image element on browsers without the requested options.
    }
  }
  const url = URL.createObjectURL(source);
  const image = new Image();
  if (typeof image.decode === "function") {
    image.src = url;
    await image.decode();
  } else {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("Image could not be decoded."));
      image.src = url;
    });
  }
  return { image, release: () => URL.revokeObjectURL(url) };
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob instanceof Blob && blob.size > 0 ? blob : null), type, quality);
    } catch {
      resolve(null);
    }
  });
}

function scaledSize(width, height, limit) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function prepareImage(file) {
  const name = file.name || "";
  if (heicTypes.has(file.type) || /\.hei[cf]$/i.test(name)) {
    return { error: "HEIC / HEIF 照片暂不支持，请在相册中转换为 JPEG 后选择。" };
  }
  if (!allowedTypes.has(file.type) || !file.size || file.size > imageLimits.bytes) {
    return { error: "请选择 8 MB 以内的 JPEG、PNG、WebP 或 GIF。" };
  }
  if (file.type === "image/gif") {
    return { entry: { id: makeImageId(), blob: file, type: file.type, name, prepared: false } };
  }

  let loaded;
  try {
    loaded = await loadSource(file);
  } catch {
    return { error: "照片无法打开，请换一张。" };
  }
  let canvas;
  let thumbCanvas;
  try {
    const full = scaledSize(loaded.image.width, loaded.image.height, maxFullEdge);
    canvas = document.createElement("canvas");
    canvas.width = full.width;
    canvas.height = full.height;
    const context = canvas.getContext("2d", { alpha: file.type !== "image/jpeg" });
    if (!context) {
      return { entry: { id: makeImageId(), blob: file, type: file.type, name, prepared: false,
        warning: "照片已原样保留，优化未生效。" } };
    }
    context.drawImage(loaded.image, 0, 0, full.width, full.height);
    loaded.release();
    loaded = undefined;

    const preferredType = file.type === "image/png" ? "image/png" : file.type;
    let optimized = await canvasToBlob(canvas, preferredType, preferredType === "image/png" ? undefined : 0.82);
    let outputType = optimized?.type || preferredType;
    if (!optimized && preferredType !== "image/jpeg") {
      optimized = await canvasToBlob(canvas, "image/jpeg", 0.82);
      outputType = optimized?.type || "image/jpeg";
    }
    const entry = optimized && optimized.size <= file.size
      ? { id: makeImageId(), blob: optimized, type: outputType, name, prepared: true }
      : { id: makeImageId(), blob: file, type: file.type, name, prepared: false,
          warning: "照片已原样保留，优化未减小体积。" };

    const small = scaledSize(full.width, full.height, maxThumbEdge);
    thumbCanvas = document.createElement("canvas");
    thumbCanvas.width = small.width;
    thumbCanvas.height = small.height;
    const thumbContext = thumbCanvas.getContext("2d", { alpha: outputType !== "image/jpeg" });
    if (thumbContext) {
      thumbContext.drawImage(canvas, 0, 0, small.width, small.height);
      const thumbType = outputType === "image/png" ? "image/png" : outputType;
      const thumb = await canvasToBlob(thumbCanvas, thumbType, thumbType === "image/png" ? undefined : 0.7);
      if (thumb) {
        entry.thumb = thumb;
        entry.thumbType = thumbType;
      }
    }
    return { entry };
  } finally {
    loaded?.release();
    if (canvas) canvas.width = 0;
    if (thumbCanvas) thumbCanvas.width = 0;
  }
}

export function bindImagePicker(section, { onChange } = {}) {
  const input = section.querySelector('input[type="file"]');
  const gallery = section.querySelector("[data-image-gallery]");
  const clear = section.querySelector("[data-image-clear]");
  const status = section.querySelector('[role="status"]');
  let images = [];
  let loading = false;
  let generation = 0;

  function actionButton(label, action, entry, index) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mfp-image-action";
    button.textContent = label;
    button.dataset.imageAction = action;
    button.dataset.imageId = entry.id;
    button.setAttribute("aria-label", entry.kind === "drawing" ? label + "画作" : `${label}第 ${index + 1} 张照片`);
    return button;
  }

  function render() {
    paint(gallery, images, (entry, index, image) => {
      const item = document.createElement("figure");
      item.className = "mfp-image-item";
      const actions = document.createElement("figcaption");
      actions.className = "mfp-image-actions";
      if (index > 0) actions.append(actionButton("前移", "before", entry, index));
      if (index < images.length - 1) actions.append(actionButton("后移", "after", entry, index));
      actions.append(actionButton("移除", "remove", entry, index));
      item.append(image, actions);
      return item;
    }, { thumbnail: true });
    if (clear) clear.hidden = !images.some(entry => entry.kind !== "drawing");
  }

  function setImages(next, notify = true) {
    images = normalizeImages(next);
    render();
    if (notify) onChange?.();
  }

  function findIndex(id) {
    return images.findIndex(entry => entry.id === id);
  }

  gallery?.addEventListener("click", event => {
    const button = event.target.closest("[data-image-action]");
    if (!button) return;
    const index = findIndex(button.dataset.imageId);
    if (index < 0) return;
    if (button.dataset.imageAction === "remove") {
      const drawing = images[index].kind === "drawing";
      setImages(images.filter((_, position) => position !== index));
      status.textContent = drawing ? "画作已移除。" : "照片已移除。";
    } else {
      const target = button.dataset.imageAction === "before" ? index - 1 : index + 1;
      const next = [...images];
      [next[index], next[target]] = [next[target], next[index]];
      setImages(next);
      status.textContent = "图片顺序已调整。";
    }
    input.focus();
  });

  clear?.addEventListener("click", () => {
    setImages(images.filter(entry => entry.kind === "drawing"));
    status.textContent = "照片已清空。";
    input.focus();
  });

  input.addEventListener("change", async () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;
    const version = ++generation;
    loading = true;
    const next = [...images];
    const problems = [];
    try {
      for (const [index, file] of files.entries()) {
        if (version !== generation) return;
        status.textContent = `正在处理第 ${index + 1}/${files.length} 张照片……`;
        await new Promise(resolve => setTimeout(resolve, 0));
        if (next.filter(entry => entry.kind !== "drawing").length >= imageLimits.count) {
          problems.push(`最多 ${imageLimits.count} 张照片`);
          break;
        }
        const result = await prepareImage(file);
        if (version !== generation) return;
        if (result.error) {
          problems.push(result.error);
          continue;
        }
        const total = next.reduce((sum, entry) => sum + entry.blob.size, 0) + result.entry.blob.size;
        if (total > imageLimits.totalBytes) {
          problems.push(`照片和画作总计不能超过 ${imageLimits.totalBytes / 1024 / 1024} MB`);
          continue;
        }
        next.push(result.entry);
        if (result.entry.warning) problems.push(result.entry.warning);
      }
      if (version !== generation) return;
      const added = next.length - images.length;
      setImages(next);
      status.textContent = problems.length
        ? `已添加 ${added} 张。` + problems.map(message => message.replace(/。$/u, "")).join("；") + "。"
        : `已添加 ${added} 张照片，共 ${next.filter(entry => entry.kind !== "drawing").length} 张。`;
    } finally {
      if (version === generation) loading = false;
    }
  });

  function reset(initialImages) {
    generation += 1;
    loading = false;
    input.value = "";
    status.textContent = "";
    setImages(initialImages ?? [], false);
  }

  reset([]);

  return {
    get images() { return images.map(entry => ({ ...entry })); },
    get loading() { return loading; },
    attachDrawing(blob) {
      if (loading) throw new Error("照片还在读取，请稍候再保存画作。");
      const drawing = { id: makeImageId(), blob, type: "image/png", kind: "drawing" };
      setImages(validateImages([...images.filter(entry => entry.kind !== "drawing"), drawing]));
    },
    reset,
  };
}
