import { canvasToBlob } from "./memory-image.js";

const width = 480;
const height = 320;

export function bindMemoryDrawing(section, onSave) {
  const toggle = section.querySelector("[data-drawing-toggle]");
  const workspace = section.querySelector("[data-drawing-workspace]");
  const canvas = workspace.querySelector("canvas");
  const tools = [...workspace.querySelectorAll("[data-drawing-tool]")];
  const undo = workspace.querySelector("[data-drawing-undo]");
  const clear = workspace.querySelector("[data-drawing-clear]");
  const save = workspace.querySelector("[data-drawing-save]");
  const status = section.querySelector("[data-drawing-status]");
  const actions = [];
  let context;
  let active;
  let tool = "brush";
  let ink;
  let saving = false;
  let generation = 0;

  function setOpen(open) {
    workspace.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "收起画布" : "打开画布";
  }

  function selectTool(value) {
    tool = value;
    for (const button of tools) {
      button.setAttribute("aria-pressed", String(button.dataset.drawingTool === tool));
    }
  }

  function updateActions() {
    undo.disabled = !actions.length;
    clear.disabled = actions.length === actions.lastIndexOf(null) + 1;
  }

  function draw(stroke, from = 0) {
    const { points, erase } = stroke;
    const size = erase ? 24 : 5;
    context.globalCompositeOperation = erase ? "destination-out" : "source-over";
    context.fillStyle = context.strokeStyle = ink;
    context.lineWidth = size;
    context.beginPath();
    if (points.length === 1) {
      context.arc(points[0].x, points[0].y, size / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.moveTo(points[from].x, points[from].y);
      for (const { x, y } of points.slice(from + 1)) context.lineTo(x, y);
      context.stroke();
    }
  }

  function repaint() {
    context.clearRect(0, 0, width, height);
    for (const stroke of actions.slice(actions.lastIndexOf(null) + 1)) draw(stroke);
    updateActions();
  }

  function position(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * width / rect.width,
      y: (event.clientY - rect.top) * height / rect.height };
  }

  function appendPoint(event) {
    if (active?.id !== event.pointerId) return;
    const point = position(event);
    const last = active.points.at(-1);
    if (last.x === point.x && last.y === point.y) return;
    active.points.push(point);
    draw(active, active.points.length - 2);
  }

  function endStroke(event) {
    if (active?.id !== event.pointerId) return;
    if (event.type === "pointerup") appendPoint(event);
    active = undefined;
    updateActions();
  }

  toggle.addEventListener("click", () => {
    if (!workspace.hidden) {
      setOpen(false);
      return;
    }
    if (!context) {
      const scale = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        status.textContent = "此浏览器暂时无法打开画布，可以继续记录文字。";
        return;
      }
      context.scale(canvas.width / width, canvas.height / height);
      context.lineCap = context.lineJoin = "round";
      ink = getComputedStyle(canvas).color;
    }
    setOpen(true);
  });

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || active || saving) return;
    canvas.setPointerCapture(event.pointerId);
    active = { id: event.pointerId, erase: tool === "eraser", points: [position(event)] };
    actions.push(active);
    draw(active);
    status.textContent = "";
  });
  canvas.addEventListener("pointermove", appendPoint);
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(event, endStroke);
  }
  for (const button of tools) {
    button.addEventListener("click", () => selectTool(button.dataset.drawingTool));
  }
  undo.addEventListener("click", () => {
    if (active || saving) return;
    actions.pop();
    repaint();
    status.textContent = "已撤销上一步。";
  });
  clear.addEventListener("click", () => {
    if (active || saving) return;
    actions.push(null);
    repaint();
    status.textContent = "画布已清空。";
  });
  save.addEventListener("click", async () => {
    if (active || saving) return;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels.some((value, index) => index % 4 === 3 && value > 0)) {
      status.textContent = "画布还是空白的，画几笔后再保存。";
      return;
    }
    const version = generation;
    const output = document.createElement("canvas");
    saving = save.disabled = true;
    try {
      output.width = canvas.width;
      output.height = canvas.height;
      const paper = output.getContext("2d");
      paper.fillStyle = getComputedStyle(canvas).backgroundColor;
      paper.fillRect(0, 0, output.width, output.height);
      paper.drawImage(canvas, 0, 0);
      const blob = await canvasToBlob(output, "image/png");
      if (version !== generation) return;
      if (!blob) throw new Error("暂时无法保存画作。画布内容仍保留，请重试。");
      onSave(blob);
      status.textContent = "画作已添加到回忆，可在预览中查看。";
    } catch (error) {
      if (version === generation) status.textContent = error.message;
    } finally {
      output.width = output.height = 0;
      if (version === generation) saving = save.disabled = false;
    }
  });

  return {
    get saving() { return saving; },
    reset() {
      generation += 1;
      active = context = undefined;
      actions.length = 0;
      canvas.width = canvas.height = 0;
      saving = save.disabled = false;
      status.textContent = "";
      selectTool("brush");
      updateActions();
      setOpen(false);
    },
  };
}
