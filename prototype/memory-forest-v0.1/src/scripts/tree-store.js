import { createForest, getPresetForest } from "./demo-data.js";

export { getPresetForest } from "./demo-data.js";

const databaseName = "memory-forest-demo";
const databaseVersion = 3;
const treeStoreName = "trees";
const draftStoreName = "drafts";
const resonanceStoreName = "resonances";
const draftKey = "current";
const draftImagesKey = "current-images";
// Public coordinates stay fixed. These are the roots of the source trees
// projected into the private forest, leaving room beside each for responses.
const responseRoots = new Map([
  ["story-t1", { x: 79, y: 658 }],
  ["story-t2", { x: 311, y: 625 }],
  ["story-t3", { x: 82, y: 516 }],
  ["story-t4", { x: 305, y: 750 }],
]);

export function responseRoot(storyId) {
  return responseRoots.get(storyId);
}

function draftKeys(sourceStoryId) {
  return responseRoot(sourceStoryId)
    ? [draftKey + ":" + sourceStoryId, draftImagesKey + ":" + sourceStoryId]
    : [draftKey, draftImagesKey];
}

const draftLifetime = 30 * 24 * 60 * 60 * 1000;

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const imageLimits = Object.freeze({
  count: 4,
  bytes: 8 * 1024 * 1024,
  totalBytes: 24 * 1024 * 1024,
  types: [...imageTypes],
});

let imageSequence = 0;
export function makeImageId() {
  imageSequence += 1;
  return "img_" + Date.now().toString(36) + "_" + imageSequence.toString(36);
}

function isBytes(value) {
  return value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

function bytesToBlob(bytes, type) {
  return new Blob([bytes], { type });
}

async function blobToBytes(blob) {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

export function normalizeImages(value) {
  const source = Array.isArray(value)
    ? value
    : value instanceof Blob ? [{ id: "legacy-0", blob: value, type: value.type }] : [];
  const images = [];
  for (const item of source) {
    const type = typeof item?.type === "string" ? item.type : item?.blob?.type;
    const raw = item instanceof Blob ? item : item?.blob;
    const blob = raw instanceof Blob ? raw : isBytes(item?.data) ? bytesToBlob(item.data, type) : null;
    if (!(blob instanceof Blob) || !imageTypes.has(type)) continue;
    const thumb = item?.thumb instanceof Blob ? item.thumb
      : isBytes(item?.thumbData) ? bytesToBlob(item.thumbData, item.thumbType || type) : undefined;
    images.push({
      id: typeof item?.id === "string" && item.id ? item.id : makeImageId(),
      blob,
      type,
      ...(item?.kind === "drawing" && type === "image/png" ? { kind: "drawing" } : {}),
      name: typeof item?.name === "string" ? item.name : "",
      thumb,
      thumbType: typeof item?.thumbType === "string" ? item.thumbType : undefined,
      prepared: item?.prepared === true,
      warning: typeof item?.warning === "string" ? item.warning : undefined,
    });
  }
  return images;
}

export async function serializeImages(value) {
  const list = validateImages(value);
  const stored = [];
  for (const entry of list) {
    stored.push({
      id: entry.id,
      type: entry.type,
      ...(entry.kind ? { kind: entry.kind } : {}),
      name: entry.name,
      data: await blobToBytes(entry.blob),
      thumbData: entry.thumb ? await blobToBytes(entry.thumb) : undefined,
      thumbType: entry.thumbType,
      prepared: entry.prepared,
      warning: entry.warning,
    });
  }
  return stored;
}

export function validateImages(value) {
  const images = normalizeImages(value);
  const drawings = images.filter(entry => entry.kind === "drawing").length;
  if (drawings > 1) throw new RangeError("每棵记忆树可保存一幅画作。");
  if (images.length - drawings > imageLimits.count) {
    throw new RangeError(`每棵记忆树最多 ${imageLimits.count} 张照片。`);
  }
  const total = images.reduce((sum, entry) => sum + entry.blob.size, 0);
  if (total > imageLimits.totalBytes) {
    throw new RangeError(`照片和画作总计不能超过 ${imageLimits.totalBytes / 1024 / 1024} MB。`);
  }
  for (const entry of images) {
    if (!entry.blob.size || entry.blob.size > imageLimits.bytes) {
      throw new RangeError(entry.kind === "drawing" ? "画作需在 8 MB 以内。" : "每张照片需在 8 MB 以内。");
    }
  }
  return images;
}

export function storageErrorMessage(error) {
  if (error instanceof RangeError) return error.message;
  if (error?.name === "QuotaExceededError" || error?.code === 22 || error?.code === 1014) {
    return "设备存储空间不足，原记忆仍保留。请移除部分照片或画作后重试。";
  }
  if (error?.name === "AbortError") return "保存过程被中断，原记忆仍保留，请重试。";
  if (error?.name === "DataCloneError" || /Blob\/File data/i.test(error?.message ?? "")) {
    return "此浏览器无法直接保存照片数据，请更新浏览器或换用最新版本的 Safari / Chrome 后重试。";
  }
  return "暂时无法保存，原记忆仍保留，请重试。";
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    let blocked = false;

    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) request.result.createObjectStore(treeStoreName, { keyPath: "id" });
      if (oldVersion < 2) request.result.createObjectStore(draftStoreName, { keyPath: "id" });
      if (oldVersion < 3) request.result.createObjectStore(resonanceStoreName, { keyPath: ["from", "to"] });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close other tabs using the memory forest database and retry."));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function runStoreRequest(storeNames, mode, createRequest, onSuccess) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(storeNames, mode);
      const store = transaction.objectStore(storeNames[0]);
      let result;

      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => {
        reject(transaction.error ?? new DOMException("Memory transaction aborted.", "AbortError"));
      };

      const request = createRequest(store);
      request.onsuccess = () => {
        try {
          result = onSuccess ? onSuccess(store, request.result, transaction) : request.result;
        } catch (error) {
          reject(error);
          try {
            transaction.abort();
          } catch {
            // An already-aborted transaction still reports the original error.
          }
        }
      };
    });
  } finally {
    database.close();
  }
}

function treeId(id) {
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("A tree ID must be a non-empty string.");
  }
  return id;
}

function removeResonances(transaction, id) {
  const cursor = transaction.objectStore(resonanceStoreName).openCursor();
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    if (entry.value.from === id || entry.value.to === id) entry.delete();
    entry.continue();
  };
}

function putTree(store, id, existing, changes) {
  const { title, content, position, appearanceSeed, isPrivate = true, occurredAt = null, images, sourceStoryId } =
    { ...existing, ...changes };
  if (typeof title !== "string" || typeof content !== "string") {
    throw new TypeError("A tree requires a title and content.");
  }
  if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) {
    throw new TypeError("A tree position requires finite x and y coordinates.");
  }
  if (!Number.isSafeInteger(appearanceSeed) || isPrivate !== true) {
    throw new TypeError("A local tree requires an integer appearance seed and must remain private.");
  }
  if (occurredAt !== null && typeof occurredAt !== "string") {
    throw new TypeError("A memory occurrence needs a date string or null.");
  }

  const savedImages = Array.isArray(images) ? images : [];

  const now = new Date().toISOString();
  const record = {
    id,
    title,
    content,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    occurredAt,
    ...(savedImages.length ? { images: savedImages } : {}),
    ...(responseRoot(sourceStoryId) ? { sourceStoryId } : {}),
    position: { x: position.x, y: position.y },
    appearanceSeed,
    isPrivate: true,
  };
  if (existing && (title !== existing.title || content !== existing.content)) {
    removeResonances(store.transaction, id);
  }
  store.put(record);
  return record;
}

// The caller supplies a stable ID. Edits can omit fields that should stay as saved.
export async function saveTree(tree, { completeDraft = false } = {}) {
  const id = treeId(tree.id);
  const images = tree.images === undefined ? undefined : await serializeImages(tree.images);
  const stores = [treeStoreName, resonanceStoreName];
  if (completeDraft) stores.push(draftStoreName);
  return runStoreRequest(stores, "readwrite", store => store.get(id), (store, existing, transaction) => {
    if (completeDraft) {
      // Clear only the matching draft, in the same transaction as planting.
      const drafts = transaction.objectStore(draftStoreName);
      const [textKey, imagesKey] = draftKeys(tree.sourceStoryId);
      const pending = drafts.get(textKey);
      pending.onsuccess = () => {
        if (pending.result?.treeId === id) {
          drafts.delete(textKey);
          drafts.delete(imagesKey);
        }
      };
      if (existing) return existing;
    }
    // The read and write share a transaction, so edits use the current record.
    return putTree(store, id, existing, { ...tree, images });
  });
}

// Edits target an existing private tree by its storage ID.
export async function updateStory(id, { title, content, occurredAt, images, image } = {}) {
  const key = treeId(id);
  const changes = {};
  if (title !== undefined) changes.title = title;
  if (content !== undefined) changes.content = content;
  if (occurredAt !== undefined) changes.occurredAt = occurredAt;
  if (images !== undefined) changes.images = await serializeImages(images);
  else if (image !== undefined) changes.images = await serializeImages(image ? [image] : []);
  else {
    const raw = await readRawTree(id);
    if (raw && !Array.isArray(raw.images) && raw.image instanceof Blob) {
      changes.images = await serializeImages([raw.image]);
    }
  }
  return runStoreRequest([treeStoreName, resonanceStoreName], "readwrite", store => store.get(key), (store, existing) => {
    if (existing) return putTree(store, key, existing, { ...changes, isPrivate: true });
  });
}

function readRawTree(id) {
  return runStoreRequest([treeStoreName], "readonly", store => store.get(treeId(id)));
}

export async function getTree(id) {
  const key = treeId(id);
  const record = await runStoreRequest([treeStoreName], "readonly", store => store.get(key));
  if (!record) return;
  const { image, ...rest } = record;
  return { ...rest, images: normalizeImages(record.images ?? image) };
}

export async function getAllTrees() {
  return runStoreRequest([treeStoreName], "readonly", store => store.getAll());
}

export async function deleteTree(id) {
  const key = treeId(id);
  return runStoreRequest([treeStoreName, resonanceStoreName], "readwrite", store => {
    removeResonances(store.transaction, key);
    return store.delete(key);
  });
}

export async function clearResonances() {
  return runStoreRequest([resonanceStoreName], "readwrite", store => store.clear());
}

export async function saveResonances(story, candidates, matches, signal) {
  return runStoreRequest([treeStoreName, resonanceStoreName], "readwrite", store => store.getAll(), (store, records) => {
    if (signal.aborted) return;
    const current = new Map(records.map(record => [record.id, record]));
    const unchanged = record => {
      const saved = current.get(record.id);
      return saved?.isPrivate === true && saved.title === record.title && saved.content === record.content;
    };
    if (!unchanged(story)) return;
    const relations = store.transaction.objectStore(resonanceStoreName);
    for (const { candidate, score, theme } of matches) {
      const other = candidates[candidate];
      if (!other || other.id === story.id || !unchanged(other)) continue;
      const [from, to] = [story.id, other.id].sort();
      relations.put({ from, to, score, theme });
    }
  });
}

function privateTreeViewId(id) {
  // Keep arbitrary legacy keys safe for SVG markup and DOM selectors.
  return "p_" + Array.from(id, character => character.codePointAt(0).toString(16)).join("_");
}

function privateStory(record, viewId, { light = false } = {}) {
  const images = light ? [] : normalizeImages(record.images ?? record.image);
  return {
    id: "story-" + viewId,
    treeId: viewId,
    recordId: record.id,
    title: record.title,
    body: record.content.trim() ? [record.content] : [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    occurredAt: record.occurredAt ?? null,
    images,
    image: images[0]?.blob,
    sourceStoryId: record.sourceStoryId,
    kicker: responseRoot(record.sourceStoryId) ? "我的回应" : "我的记忆",
    meta: responseRoot(record.sourceStoryId) ? "本机回应 · 私人" : "保存在此浏览器",
    rel: [],
  };
}

export async function getPersonalForest() {
  const { records, links } = await runStoreRequest(
    [treeStoreName, resonanceStoreName], "readonly", store => store.getAll(), (store, records) => {
      const snapshot = { records, links: [] };
      const request = store.transaction.objectStore(resonanceStoreName).getAll();
      request.onsuccess = () => { snapshot.links = request.result; };
      return snapshot;
    },
  );
  const presets = getPresetForest();
  const originals = new Map(Object.values(presets.stories).map(story => [story.id, story]));
  const trees = [];
  const stories = [];
  const visible = [];
  const sources = new Set();
  for (const record of records) {
    const id = privateTreeViewId(record.id);
    const story = privateStory(record, id, { light: true });
    stories.push(story);
    trees.push({
      id, storyId: story.id, recordId: record.id, source: "private",
      shape: "broad", x: record.position.x, y: record.position.y,
      s: responseRoot(record.sourceStoryId) ? .82 : 1, layer: "near", seed: record.appearanceSeed,
    });
    const original = originals.get(record.sourceStoryId);
    const position = responseRoot(record.sourceStoryId);
    if (!original || !position) continue;
    if (!sources.has(original.id)) {
      sources.add(original.id);
      const source = presets.trees.find(tree => tree.id === original.treeId);
      trees.push({ ...source, ...position, s: .78 });
      stories.push({ ...original, kicker: "精选原故事", meta: "回应的起点", rel: [] });
    }
    visible.push({ from: original.treeId, to: id, kind: "response" });
  }
  const byId = new Set(records.map(record => record.id));
  const degree = new Map();
  for (const { from, to, score, theme } of links.sort((a, b) => b.score - a.score)) {
    if (!byId.has(from) || !byId.has(to) || (degree.get(from) ?? 0) >= 3 || (degree.get(to) ?? 0) >= 3) continue;
    degree.set(from, (degree.get(from) ?? 0) + 1);
    degree.set(to, (degree.get(to) ?? 0) + 1);
    visible.push({ from: privateTreeViewId(from), to: privateTreeViewId(to), theme, kind: "resonance" });
  }
  return createForest(trees, stories, visible);
}

export async function getPersonalStory(id) {
  const record = await getTree(id);
  if (record) return privateStory(record, privateTreeViewId(record.id));
}

export async function getDraft(sourceStoryId) {
  const [textKey, imagesKey] = draftKeys(sourceStoryId);
  return runStoreRequest([draftStoreName], "readwrite", store => store.get(textKey), (store, draft) => {
    if (!draft) return;
    if (draft.updatedAt <= Date.now() - draftLifetime) {
      store.delete(textKey);
      store.delete(imagesKey);
      return;
    }
    const pending = store.get(imagesKey);
    pending.onsuccess = () => {
      if (pending.result?.treeId === draft.treeId) {
        draft.images = normalizeImages(pending.result.images);
        draft.imageKey = pending.result.imageKey ?? "";
      }
    };
    return draft;
  });
}

export async function saveDraft(draft, { imagesChanged = false } = {}) {
  const id = treeId(draft.treeId);
  const [textKey, imagesKey] = draftKeys(draft.sourceStoryId);
  const images = imagesChanged ? await serializeImages(draft.images ?? []) : undefined;
  return runStoreRequest([treeStoreName, draftStoreName], "readwrite", trees => trees.get(id),
    (_trees, existing, transaction) => {
      if (existing) throw new Error("This draft has already been planted.");
      const drafts = transaction.objectStore(draftStoreName);
      drafts.put({
        id: textKey,
        treeId: id,
        title: draft.title,
        content: draft.content,
        occurredAt: draft.occurredAt ?? null,
        ...(responseRoot(draft.sourceStoryId) ? { sourceStoryId: draft.sourceStoryId } : {}),
        appearanceSeed: draft.appearanceSeed,
        updatedAt: Date.now(),
      });
      if (imagesChanged) {
        if (images.length) {
          drafts.put({
            id: imagesKey,
            treeId: id,
            imageKey: draft.imageKey ?? "",
            images,
            updatedAt: Date.now(),
          });
        } else {
          drafts.delete(imagesKey);
        }
      }
    });
}
