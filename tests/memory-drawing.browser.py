"""Run against the loopback production app with optional screenshot output."""

import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ORIGIN = sys.argv[1].rstrip("/")
assert urlsplit(ORIGIN).hostname in {"localhost", "127.0.0.1", "::1"}
SCREENSHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
TITLE = "松林里的午后"
BODY = "我记得树下那片缓缓移动的影子。"
TREE = [
    [(0.48, 0.84), (0.50, 0.45), (0.51, 0.16)],
    [(0.50, 0.19), (0.36, 0.38), (0.45, 0.36)],
    [(0.51, 0.19), (0.66, 0.39), (0.54, 0.36)],
    [(0.45, 0.36), (0.31, 0.55), (0.44, 0.52)],
    [(0.54, 0.36), (0.70, 0.56), (0.56, 0.52)],
    [(0.44, 0.52), (0.29, 0.69), (0.48, 0.65)],
    [(0.56, 0.52), (0.73, 0.68), (0.52, 0.65)],
    [(0.18, 0.84), (0.32, 0.80), (0.48, 0.84), (0.63, 0.79), (0.82, 0.83)],
]


def stroke(cdp, canvas, points, kind):
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    assert box and box["width"] > 200
    points = [(box["x"] + x * box["width"], box["y"] + y * box["height"]) for x, y in points]
    if kind == "touch":
        for i, (x, y) in enumerate(points):
            cdp.send("Input.dispatchTouchEvent", {
                "type": "touchStart" if i == 0 else "touchMove", "touchPoints": [{"x": x, "y": y}],
            })
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        return
    for event, (x, y), buttons in [
        ("mousePressed", points[0], 1),
        *(("mouseMoved", point, 1) for point in points[1:]),
        ("mouseReleased", points[-1], 0),
    ]:
        cdp.send("Input.dispatchMouseEvent", {
            "type": event, "x": x, "y": y, "button": "none" if event == "mouseMoved" else "left",
            "buttons": buttons, "clickCount": 1, "pointerType": kind,
        })


def has_ink(canvas):
    return canvas.evaluate("""canvas => canvas.getContext('2d')
        .getImageData(0, 0, canvas.width, canvas.height).data.some((alpha, i) => i % 4 === 3 && alpha > 0)""")


def open_memory(frame, tree, title):
    if frame.locator("#mfpPhone").get_attribute("data-state") != "focus":
        tree.click()
    frame.locator("#mfpTag").click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text(title)


def verify(browser, mobile):
    size = {"width": 375, "height": 812} if mobile else {"width": 1280, "height": 900}
    context = browser.new_context(viewport=size, device_scale_factor=3 if mobile else 1,
                                  is_mobile=mobile, has_touch=mobile, reduced_motion="reduce")
    context.add_init_script("localStorage.setItem('memory-forest:welcome-completed', '1')")
    page = context.new_page()
    errors, ai_calls = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(ORIGIN + "/") else route.abort())
    page.route(f"{ORIGIN}/api/memory-cues", lambda route: (ai_calls.append(route.request.url), route.abort()))
    page.goto(f"{ORIGIN}/forest")
    cdp = context.new_cdp_session(page)
    frame = page.frame_locator(".forest-frame")
    open_memory(frame, frame.locator('[data-pick="t1"]'), "外婆家的那口井")
    expect(frame.locator("#mfpStoryImages")).to_be_hidden()
    expect(frame.locator("#mfpSheetText p").first).to_be_visible()
    frame.locator("#mfpClose").click()
    frame.locator("#mfpPlant").click()
    frame.locator("#mfpMemoryTitle").fill(TITLE)
    frame.locator("#mfpPreviewMemory").click()
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("写下正文或保存一幅画作")
    if mobile:
        frame.locator("#mfpMemoryContent").fill(BODY)
    frame.get_by_role("button", name="打开画布").click()
    canvas = frame.locator("canvas.mfp-drawing-canvas")
    assert canvas.evaluate("canvas => canvas.width === 480 * devicePixelRatio")
    assert canvas.evaluate("canvas => getComputedStyle(canvas).touchAction") == "none"
    for control in frame.locator(".mfp-drawing-tools button").all():
        assert control.bounding_box()["height"] >= 44
    save = frame.get_by_role("button", name="保存画作")
    save.click()
    expect(frame.locator("[data-drawing-status]")).to_contain_text("画布还是空白的")
    expect(frame.get_by_role("button", name="查看画作")).to_have_count(0)
    line = [(0.25, 0.35), (0.48, 0.4), (0.72, 0.48)]
    mode = "touch" if mobile else "mouse"
    canvas.scroll_into_view_if_needed()
    scroll = frame.locator(".mfp-compose-scroll")
    scroll_top = scroll.evaluate("element => element.scrollTop")
    stroke(cdp, canvas, line, mode)
    assert has_ink(canvas)
    assert scroll.evaluate("element => element.scrollTop") == scroll_top
    frame.get_by_role("button", name="橡皮擦").click()
    stroke(cdp, canvas, line, mode)
    assert not has_ink(canvas)
    frame.get_by_role("button", name="撤销").click()
    assert has_ink(canvas)
    frame.get_by_role("button", name="清空", exact=True).click()
    assert not has_ink(canvas)
    frame.get_by_role("button", name="撤销").click()
    assert has_ink(canvas)
    frame.get_by_role("button", name="清空", exact=True).click()
    frame.get_by_role("button", name="画笔").click()
    if not mobile:
        stroke(cdp, canvas, [(0.22, 0.22), (0.26, 0.25)], "pen")
        assert has_ink(canvas)
        frame.get_by_role("button", name="撤销").click()
        assert not has_ink(canvas)
    for points in TREE:
        stroke(cdp, canvas, points, mode)
    if SCREENSHOTS:
        frame.locator("#mfpDrawing").evaluate(
            "element => element.scrollIntoView({block: 'center'})")
        page.screenshot(path=SCREENSHOTS / ("mobile.png" if mobile else "desktop.png"), animations="disabled")
    save.click()
    expect(frame.locator("[data-drawing-status]")).to_contain_text("画作已添加")
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存在此浏览器")
    page.goto(f"{ORIGIN}/forest")
    frame.locator("#mfpPlant").click()
    expect(frame.locator("#mfpMemoryImagePicker").get_by_role("button", name="查看画作")).to_be_visible()
    frame.locator("#mfpPreviewMemory").click()
    expect(frame.locator("#mfpReviewImages").get_by_role("button", name="查看画作")).to_be_visible()
    if mobile:
        expect(frame.locator("#mfpReviewContent")).to_have_text(BODY)
    else:
        expect(frame.locator("#mfpReviewContent")).to_be_hidden()
        frame.locator("html").evaluate("""() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (value, ...args) {
            if (this.name === "trees" && value.images?.some(image => image.kind === "drawing")) {
              IDBObjectStore.prototype.put = put;
              throw new DOMException("Test quota failure", "QuotaExceededError");
            }
            return put.call(this, value, ...args);
          };
        }""")
        frame.locator("#mfpPlantMemory").click()
        expect(frame.locator("#mfpDraftStatus")).to_contain_text("设备存储空间不足")
        expect(frame.locator("#mfpReviewImages").get_by_role("button", name="查看画作")).to_be_visible()
    frame.locator("#mfpPlantMemory").click()
    expect(frame.locator("#mfpPlantResult")).to_have_text("回忆树已种下。")
    page.goto(f"{ORIGIN}/my-forest")
    tree = frame.get_by_role("button", name="记忆树：" + TITLE, exact=True)
    open_memory(frame, tree, TITLE)
    media = frame.locator("#mfpStoryImages")
    drawing = media.get_by_role("button", name="查看画作")
    expect(drawing).to_be_visible()
    drawing.click()
    image = frame.get_by_role("dialog", name="画作查看").get_by_alt_text("完整画作")
    expect(image).to_be_visible()
    assert image.evaluate("image => image.decode().then(() => image.naturalWidth / image.naturalHeight)") == 1.5
    frame.get_by_role("button", name="关闭画作查看").click()
    if SCREENSHOTS and mobile:
        page.screenshot(path=SCREENSHOTS / "mobile-story.png", animations="disabled")
    record = frame.locator("html").evaluate("""async () => {
      const { getTree, getAllTrees, getDraft } = await import('./src/scripts/tree-store.js');
      const [raw] = await getAllTrees();
      const tree = await getTree(raw.id);
      const { blob, kind } = tree.images[0];
      return { id: tree.id, kind, type: blob.type, size: blob.size, content: tree.content, draft: !!(await getDraft()) };
    }""")
    assert record["kind"] == "drawing" and record["type"] == "image/png" and record["size"] > 0
    assert record["content"] == (BODY if mobile else "") and not record["draft"]
    frame.locator("#mfpDeleteTree").click()
    frame.locator("#mfpConfirmDelete").click()
    expect(tree).to_have_count(0)
    assert frame.locator("html").evaluate("""async (_, id) => {
      const { getTree } = await import('./src/scripts/tree-store.js');
      return !(await getTree(id));
    }""", record["id"])
    assert frame.locator("html").evaluate("root => root.scrollWidth <= root.clientWidth")
    assert not ai_calls and not errors, (ai_calls, errors)
    context.close()
    print(f"PASS {size['width']}×{size['height']} ({mode}): ink, eraser, undo, clear, PNG draft and memory, reload, deletion", flush=True)


with sync_playwright() as playwright:
    if SCREENSHOTS:
        SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"))
    for mobile in (False, True):
        verify(browser, mobile)
    browser.close()
