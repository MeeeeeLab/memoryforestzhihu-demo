"""Run with Python Playwright against a loopback production server.

Example: python3 tests/memory-companion.browser.py http://127.0.0.1:4317
"""

import os
import re
import sys
import struct
import zlib
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ORIGIN = sys.argv[1].rstrip("/")
assert urlsplit(ORIGIN).hostname in {"localhost", "127.0.0.1", "::1"}
API = f"{ORIGIN}/api/memory-cues"
STORY = "那年我在河边捡到一颗白石头。"


def open_composer(page):
    page.add_init_script("localStorage.setItem('memory-forest:welcome-completed', '1')")
    page.goto(f"{ORIGIN}/forest")
    frame = page.frame_locator(".forest-frame")
    expect(frame.locator(".mfp-hit")).to_have_count(4)
    frame.locator("#mfpPlant").click()
    expect(frame.locator("#mfpWriteHeading")).to_be_focused()
    frame.locator("#mfpMemoryTitle").fill("一颗白石头")
    frame.locator("#mfpMemoryContent").fill(STORY)
    assert frame.locator("html").evaluate("root => root.scrollWidth <= root.clientWidth")
    return frame


def plant(frame, story):
    frame.locator("#mfpPreviewMemory").click()
    assert frame.locator("#mfpReviewContent").text_content() == story
    frame.locator("#mfpPlantMemory").click()
    expect(frame.locator("#mfpPlantResult")).to_have_text("回忆树已种下。")
    expect(frame.locator(".mfp-hit")).to_have_count(1)


def png_file():
    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

    header = struct.pack(">IIBBBBB", 80, 60, 8, 2, 0, 0, 0)
    pixels = (b"\0" + bytes([85, 125, 95]) * 80) * 60
    image = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")
    return {"name": "test-photo.png", "mimeType": "image/png", "buffer": image}


def open_tree(frame, name):
    tree = frame.get_by_role("button", name="记忆树：" + name, exact=True)
    tree_id = tree.get_attribute("data-pick")
    if not frame.locator(f'.mfp-tree.is-active[data-tree="{tree_id}"]').count():
        tree.click()
    frame.locator("#mfpTag").click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text(name)


def expect_local_image(image):
    expect(image).to_be_visible()
    expect(image).to_have_js_property("naturalWidth", 80)
    assert image.get_attribute("src").startswith("blob:")


def eight_rounds_and_persistence(page):
    requests = []
    questions = ["你在哪里捡到那颗石头？", "你还记得水声吗？", "后来石头去了哪里？"]
    questions.extend(f"你还记得第{i}个细节吗？" for i in range(4, 11))

    def mock(route):
        data = route.request.post_data_json
        requests.append(data)
        start = data["text"].index("白石头")
        route.fulfill(json={
            "status": "ok",
            "question": questions[len(requests) - 1],
            "acknowledgment": "谢谢你补充这个细节。" if len(requests) == 2 else None,
            "cues": [
                {"text": "白石头", "start": start, "end": start + 3},
                {"text": "虚构线索", "start": 0, "end": 4},
            ],
        })

    page.route(API, mock)
    frame = open_composer(page)
    assert requests == []
    frame.locator("[data-companion-start]").click()
    expect(frame.locator("#mfpCompanionQuestion")).to_have_text(questions[0])
    expect(frame.locator("[data-companion-cues] li")).to_have_text(["白石头"])
    expect(frame.locator("#mfpMemoryContent")).to_have_value(STORY)
    frame.locator("#mfpCompanionAnswer").fill("就在石桥旁边。")
    frame.locator("[data-companion-answer]").click()
    expect(frame.locator("#mfpCompanionQuestion")).to_have_text(questions[1])
    expect(frame.locator("[data-companion-status]")).to_have_text("谢谢你补充这个细节。")
    frame.locator("[data-companion-skip]").click()
    expect(frame.locator("#mfpCompanionQuestion")).to_have_text(questions[2])
    frame.locator("#mfpCompanionAnswer").fill("我把它放进了书包。")
    frame.locator("[data-companion-answer]").click()
    for i in range(3, 9):
        expect(frame.locator("#mfpCompanionQuestion")).to_have_text(questions[i])
        frame.locator("#mfpCompanionAnswer").fill(f"仅用于陪伴的细节{i}")
        frame.locator("[data-companion-context]").click()
    expect(frame.locator("#mfpCompanionQuestion")).to_have_text(questions[9])
    frame.locator("[data-companion-stop]").click()
    expect(frame.locator("[data-companion-status]")).to_contain_text("陪伴已结束")
    expect(frame.locator("[data-companion-turn]")).to_be_hidden()
    expect(frame.locator("[data-companion-cues] li")).to_have_text(["白石头"])

    accepted = STORY + "\n\n就在石桥旁边。\n\n我把它放进了书包。"
    expect(frame.locator("#mfpMemoryContent")).to_have_value(accepted)
    assert len(requests) == 10
    assert len(requests[9]["turns"]) == 9
    assert sum(item["turns"][-1]["answer"] is not None for item in requests[1:]) == 8
    assert requests[9]["turns"][0]["answer"] is None
    assert requests[9]["turns"][-1]["answer"] == "仅用于陪伴的细节8"
    assert requests[0] == {"action": "ask", "text": STORY, "turns": []}
    assert requests[2]["turns"] == [
        {"question": questions[0], "answer": "就在石桥旁边。"},
        {"question": questions[1], "answer": None},
    ]
    frame.locator("#mfpPreviewMemory").click()
    assert frame.locator("#mfpReviewContent").text_content() == accepted
    frame.locator("#mfpEditMemory").click()
    final_story = accepted.replace("白石头", "白色石子")
    frame.locator("#mfpMemoryContent").fill(final_story)
    expect(frame.locator("[data-companion-cues]")).to_be_hidden()
    plant(frame, final_story)

    page.goto(f"{ORIGIN}/my-forest")
    tree = frame.get_by_role("button", name="记忆树：一颗白石头")
    tree.click()
    frame.locator("#mfpTag").click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text("一颗白石头")
    assert frame.locator("#mfpSheetText p").text_content() == final_story
    page.goto(f"{ORIGIN}/forest")
    expect(frame.locator(".mfp-hit")).to_have_count(4)
    expect(tree).to_have_count(0)


def skip_and_restore_committed_input(page):
    requests = []
    page.route(API, lambda route: (requests.append(route.request.url), route.abort()))
    frame = open_composer(page)
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存")
    content = frame.locator("#mfpMemoryContent")
    content.dispatch_event("compositionstart")
    content.evaluate("""field => {
      field.value += 'weishuru';
      field.dispatchEvent(new InputEvent('input', {bubbles: true, isComposing: true}));
    }""")
    page.wait_for_timeout(450)
    page.reload()
    frame.locator("#mfpPlant").click()
    expect(content).to_have_value(STORY)
    content.dispatch_event("compositionstart")
    content.evaluate("(field, text) => { field.value = text; }", STORY + "微风吹过。")
    content.dispatch_event("compositionend", {"data": "微风吹过。"})
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存")
    page.reload()
    frame.locator("#mfpPlant").click()
    expect(content).to_have_value(STORY + "微风吹过。")
    plant(frame, STORY + "微风吹过。")
    assert requests == []


def read_failure_then_continue(page):
    # Leave the local endpoint unmocked. The test server has no provider key.
    frame = open_composer(page)
    with page.expect_response(lambda response: response.url == API) as response:
        frame.locator("[data-companion-start]").click()
    assert response.value.json()["reason"] == "not_configured"
    expect(frame.locator("[data-companion-status]")).to_contain_text("可以继续编辑和种树")
    frame.locator("#mfpMemoryContent").fill(STORY + "我还记得水声。")
    plant(frame, STORY + "我还记得水声。")


def late_response_is_discarded(page):
    replies = []
    page.route(API, lambda route: replies.append(route))
    frame = open_composer(page)
    frame.locator("[data-companion-start]").click()
    expect(frame.locator("[data-companion-status]")).to_contain_text("正在寻找")
    frame.locator("#mfpMemoryContent").fill("我把这段故事改成了另一段回忆。")
    replies[0].fulfill(json={
        "status": "ok", "question": "还记得石头的颜色吗？",
        "cues": [{"text": "白石头", "start": STORY.index("白石头"), "end": STORY.index("白石头") + 3}],
    })
    expect(frame.locator("[data-companion-status]")).to_contain_text("正文已修改")
    expect(frame.locator("[data-companion-turn]")).to_be_hidden()
    expect(frame.locator("[data-companion-cues]")).to_be_hidden()
    plant(frame, "我把这段故事改成了另一段回忆。")


def resonance_lifecycle(page):
    requests = []
    enabled = [True]
    theme = "与父亲一起出发的时光"

    def mock(route):
        assert "cookie" not in route.request.all_headers()
        data = route.request.post_data_json
        requests.append(data)
        assert data["action"] == "resonate"
        assert set(data["story"]) == {"title", "content"}
        assert all(set(candidate) == {"title", "content"} for candidate in data["candidates"])
        if not enabled[0]:
            route.fulfill(json={"status": "unavailable", "reason": "not_configured"})
            return
        matches = []
        for i, candidate in enumerate(data["candidates"]):
            if {candidate["title"], data["story"]["title"]} == {"山顶", "毕业的旅程"}:
                matches.append({"candidate": i, "score": 92, "theme": theme})
        route.fulfill(json={"status": "ok", "matches": matches})

    page.route(API, mock)
    frame = open_composer(page)

    def create(name, content, already_open=False):
        if not already_open:
            frame.locator("#mfpPlant").click()
        frame.locator("#mfpMemoryTitle").fill(name)
        frame.locator("#mfpMemoryContent").fill(content)
        frame.locator("#mfpPreviewMemory").click()
        frame.locator("#mfpPlantMemory").click()
        expect(frame.locator("#mfpPlantResult")).to_have_text("回忆树已种下。")

    frame.locator("#mfpMemoryImageInput").set_input_files(png_file())
    expect_local_image(frame.locator("#mfpMemoryImagePicker [data-image-gallery] img"))
    create("山顶", "小时候爸爸牵着我走到山顶。", already_open=True)
    create("毕业的旅程", "毕业以后，我和父亲坐火车去了边境。")
    assert requests == []
    expect(frame.locator(".mfp-resonance-target")).to_have_count(0)

    frame.locator("#mfpResonanceOpen").click()
    expect(frame.locator("#mfpResonanceSettings")).to_contain_text("标题和正文片段")
    assert page.context.cookies() == []
    assert requests == []
    frame.locator("#mfpResonanceConsent").click()
    expect(frame.locator("#mfpResonanceConsent")).to_have_text("关闭共鸣并清除关系")
    frame.get_by_role("button", name="关闭", exact=True).click()
    link = frame.locator(".mfp-resonance-target")
    expect(link).to_have_count(1)
    assert link.bounding_box()["width"] >= 44
    link.tap()
    expect(frame.locator("#mfpResonanceTheme")).to_have_text(theme)
    frame.get_by_role("button", name="关闭", exact=True).click()
    expect(link).to_be_focused()

    page.goto(f"{ORIGIN}/my-forest")
    expect(link).to_have_count(1)
    frame.locator("#mfpResonanceOpen").click()
    frame.locator("#mfpResonanceConsent").click()
    expect(frame.locator("#mfpResonanceConsent")).to_have_text("同意并开启共鸣")
    expect(link).to_have_count(0)
    assert frame.locator("html").evaluate("""async () => {
      const { getPersonalForest } = await import('./src/scripts/tree-store.js');
      return !(await getPersonalForest()).links.some(link => link.kind === "resonance");
    }""")
    frame.locator("#mfpResonanceConsent").click()
    expect(frame.locator("#mfpResonanceConsent")).to_have_text("关闭共鸣并清除关系")
    frame.get_by_role("button", name="关闭", exact=True).click()
    expect(link).to_have_count(1)
    with page.expect_request(lambda request: request.url == API
                             and request.post_data_json["story"]["title"] == "屏幕"):
        create("屏幕", "我在火车上修屏幕，这份工作让我头疼。")
    expect(frame.locator(".mfp-hit")).to_have_count(3)
    expect(link).to_have_count(1)

    open_tree(frame, "毕业的旅程")
    frame.locator("#mfpEditTree").click()
    frame.locator("#mfpEditTreeTitle").fill("办公室的窗")
    frame.locator("#mfpEditTreeContent").fill("我在办公室门口等面试。")
    frame.get_by_role("button", name="保存修改").click()
    expect(link).to_have_count(0)
    expect(frame.get_by_role("button", name="记忆树：办公室的窗")).to_have_count(1)
    open_tree(frame, "办公室的窗")
    frame.locator("#mfpEditTree").click()
    frame.locator("#mfpEditTreeTitle").fill("毕业的旅程")
    frame.locator("#mfpEditTreeContent").fill("毕业以后，我和父亲坐火车去了边境。")
    frame.get_by_role("button", name="保存修改").click()
    expect(link).to_have_count(1)
    open_tree(frame, "毕业的旅程")
    frame.locator("#mfpDeleteTree").click()
    frame.locator("#mfpConfirmDelete").click()
    expect(frame.locator(".mfp-hit")).to_have_count(2)
    expect(link).to_have_count(0)

    enabled[0] = False
    create("家门前", "地上的雨水慢慢干了。")
    expect(frame.locator(".mfp-hit")).to_have_count(3)
    expect(link).to_have_count(0)
    frame.locator("#mfpResonanceOpen").click()
    expect(frame.locator("#mfpResonanceNotice")).to_contain_text("暂时无法分析")
    frame.locator("#mfpResonanceConsent").click()
    expect(frame.locator("#mfpResonanceConsent")).to_have_text("同意并开启共鸣")
    frame.get_by_role("button", name="关闭", exact=True).click()
    count = len(requests)
    create("无分析", "晴天的一次散步。")
    assert len(requests) == count
    expect(link).to_have_count(0)


def resonance_storage_upgrade_and_cap(page):
    page.add_init_script("localStorage.setItem('memory-forest:welcome-completed', '1')")
    page.goto(f"{ORIGIN}/forest")
    frame = page.frame_locator(".forest-frame")
    expect(frame.locator(".mfp-hit")).to_have_count(4)
    links = frame.locator("html").evaluate("""async () => {
      const record = (id) => ({ id, title: id, content: id, isPrivate: true,
        position: { x: 195, y: 655 }, appearanceSeed: 1 });
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("memory-forest-demo", 2);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("trees", { keyPath: "id" }).put(record("existing"));
          request.result.createObjectStore("drafts", { keyPath: "id" }).put({
            id: "current", treeId: "draft", title: "未种", content: "仍是草稿", appearanceSeed: 1,
            updatedAt: Date.now(),
          });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { request.result.close(); resolve(); };
      });
      const store = await import("/forest-preview/src/scripts/tree-store.js");
      const tree = await store.getTree("existing");
      if (tree.title !== "existing" || (await store.getDraft()).title !== "未种") throw Error("Migration lost data");
      const peers = await Promise.all([0,1,2,3].map(id => store.saveTree(record("peer" + id))));
      const matches = [85, 98, 92, 90].map((score, candidate) => ({
        candidate, score, theme: String(score),
      }));
      await store.saveResonances(tree, peers, matches, new AbortController().signal);
      return (await store.getPersonalForest()).links.map(link => link.theme);
    }""")
    assert links == ["98", "92", "90"]


def optional_image_and_memory_dates(page):
    frame = open_composer(page)
    date = frame.locator("#mfpMemoryDate")
    date.fill("2010-06-15")
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存")
    page.reload()
    frame.locator("#mfpPlant").click()
    expect(date).to_have_value("2010-06-15")

    picker = frame.locator("#mfpMemoryImageInput")
    image = frame.locator("#mfpMemoryImagePicker [data-image-gallery] img")
    review_image = frame.locator("#mfpReviewImages img")
    picker.set_input_files({"name": "broken.png", "mimeType": "image/png", "buffer": b"not an image"})
    expect(frame.locator("#mfpMemoryImageStatus")).to_contain_text("照片无法打开")
    expect(image).to_be_hidden()

    picker.set_input_files([png_file(), {**png_file(), "name": "second.png"}])
    expect(image).to_have_count(2)
    expect_local_image(image.first)
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存")
    page.reload()
    frame.locator("#mfpPlant").click()
    expect(image).to_have_count(2)
    frame.locator("#mfpMemoryImagePicker [data-image-action=remove]").last.tap()
    expect(image).to_have_count(1)
    frame.locator("#mfpMemoryImagePicker [data-image-action=remove]").tap()
    expect(image).to_have_count(0)
    expect(picker).to_be_focused()
    frame.locator("#mfpPreviewMemory").click()
    expect(review_image).to_have_count(0)
    expect(frame.locator("#mfpReviewDate")).to_contain_text("2010-06-15")
    frame.locator("#mfpEditMemory").click()
    picker.set_input_files(png_file())
    expect_local_image(image)
    assert frame.locator("html").evaluate("root => root.scrollWidth <= root.clientWidth")
    frame.locator("#mfpPreviewMemory").click()
    expect_local_image(review_image)
    review_thumb = frame.get_by_role("button", name="查看第 1 张照片")
    review_thumb.focus()
    page.keyboard.press("Enter")
    expect(frame.get_by_role("dialog", name="照片查看")).to_be_visible()
    page.keyboard.press("Escape")
    expect(frame.get_by_role("dialog", name="照片查看")).to_be_hidden()
    expect(review_thumb).to_be_focused()
    frame.locator("#mfpPlantMemory").click()
    expect(frame.locator("#mfpPlantResult")).to_have_text("回忆树已种下。")

    page.goto(f"{ORIGIN}/my-forest")
    open_tree(frame, "一颗白石头")
    thumb = frame.get_by_role("button", name="查看第 1 张照片")
    thumb.focus()
    page.keyboard.press("Enter")
    expect(frame.get_by_role("dialog", name="照片查看")).to_be_visible()
    expect(frame.locator(".mfp-viewer-close")).to_be_focused()
    expect_local_image(frame.locator(".mfp-viewer-image"))
    page.keyboard.press("Escape")
    expect(frame.get_by_role("dialog", name="照片查看")).to_be_hidden()
    expect(thumb).to_be_focused()
    expect_local_image(frame.locator("#mfpStoryImages img"))
    expect(frame.locator("#mfpOccurredAt")).to_have_text("2010-06-15")
    planted_at = frame.locator("#mfpPlantedAt").text_content()
    assert planted_at not in {"", "无记录", "2010-06-15"}
    frame.locator("#mfpEditTree").click()
    expect(frame.locator("#mfpEditTreeDate")).to_have_value("2010-06-15")
    expect_local_image(frame.locator("#mfpEditImagePicker [data-image-gallery] img"))
    frame.locator("#mfpEditTreeDate").fill("2011-07-16")
    frame.locator("#mfpEditTreeTitle").fill("河边的白石头")
    frame.locator("#mfpEditTreeContent").fill("那天下午，风从水面吹过。")
    frame.get_by_role("button", name="保存修改", exact=True).click()
    expect(frame.locator("#mfpResonanceDialog")).to_be_hidden()
    expect(frame.get_by_role("button", name="记忆树：河边的白石头", exact=True)).to_have_count(1)
    page.goto(f"{ORIGIN}/my-forest")
    open_tree(frame, "河边的白石头")
    expect(frame.locator("#mfpSheetText")).to_have_text("那天下午，风从水面吹过。")
    expect(frame.locator("#mfpOccurredAt")).to_have_text("2011-07-16")
    expect(frame.locator("#mfpPlantedAt")).to_have_text(planted_at)
    expect_local_image(frame.locator("#mfpStoryImages img"))

    frame.locator("#mfpDeleteTree").click()
    expect(frame.locator("#mfpConfirmDelete")).to_be_visible()
    frame.get_by_role("button", name="关闭", exact=True).click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text("河边的白石头")
    expect_local_image(frame.locator("#mfpStoryImages img"))

    frame.locator("#mfpEditTree").click()
    frame.locator("#mfpEditImageInput").set_input_files({
        "name": "not-supported.txt", "mimeType": "text/plain", "buffer": b"not a photo",
    })
    expect(frame.locator("#mfpEditImagePicker [role=status]")).to_contain_text("8 MB 以内")
    expect_local_image(frame.locator("#mfpEditImagePicker [data-image-gallery] img"))
    frame.locator("#mfpEditImagePicker [data-image-action=remove]").tap()
    expect(frame.locator("#mfpEditImagePicker [data-image-gallery] img")).to_be_hidden()
    frame.get_by_role("button", name="保存修改", exact=True).click()
    expect(frame.locator("#mfpResonanceDialog")).to_be_hidden()
    page.goto(f"{ORIGIN}/my-forest")
    open_tree(frame, "河边的白石头")
    expect(frame.locator("#mfpStoryImages img")).to_be_hidden()
    expect(frame.locator("#mfpOccurredAt")).to_have_text("2011-07-16")


def failed_photo_write_saves_text(page):
    frame = open_composer(page)
    frame.locator("#mfpMemoryImageInput").set_input_files(png_file())
    expect_local_image(frame.locator("#mfpMemoryImagePicker [data-image-gallery] img"))
    frame.locator("html").evaluate("""() => {
      const put = IDBObjectStore.prototype.put;
      window.photoWriteAttempts = 0;
      IDBObjectStore.prototype.put = function (value, ...args) {
        const request = put.call(this, value, ...args);
        if (this.name === "trees" && value.images?.length) {
          window.photoWriteAttempts++;
          this.transaction.abort();
        }
        return request;
      };
    }""")
    frame.locator("#mfpPreviewMemory").click()
    expect_local_image(frame.locator("#mfpReviewImages img"))
    frame.locator("#mfpPlantMemory").click()
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("文字和照片草稿仍保留")
    expect(frame.locator("#mfpReviewContent")).to_have_text(STORY)
    expect(frame.locator("#mfpReviewImages img")).to_have_count(1)
    frame.locator("#mfpEditMemory").click()
    frame.locator("#mfpMemoryImagePicker [data-image-clear]").tap()
    plant(frame, STORY)
    assert frame.locator("html").evaluate("() => window.photoWriteAttempts") == 1
    page.goto(f"{ORIGIN}/my-forest")
    open_tree(frame, "一颗白石头")
    expect(frame.locator("#mfpSheetText")).to_have_text(STORY)
    expect(frame.locator("#mfpStoryImages img")).to_be_hidden()
    expect(frame.locator("#mfpOccurredAt")).to_have_text("未填写")


def protected_api_degrades_without_blocking_planting(page):
    frame = open_composer(page)
    expect(frame.locator("#mfpCompanionConsent")).to_contain_text("正文片段和你提交的回答")
    # An edge proxy may emit HTML before the app can return its JSON response.
    page.route(API, lambda route: route.fulfill(status=403, content_type="text/html", body="Forbidden"))
    frame.locator("[data-companion-start]").click()
    expect(frame.locator("[data-companion-status]")).to_contain_text("AI 陪伴暂时不可用")
    expect(frame.locator("#mfpMemoryContent")).to_have_value(STORY)
    plant(frame, STORY)
    open_tree(frame, "一颗白石头")
    expect(frame.locator("#mfpSheetText")).to_have_text(STORY)


def viewport_recovery_keeps_review_buttons_reachable(page):
    frame = open_composer(page)
    page.evaluate("""() => {
      Object.defineProperty(visualViewport, "offsetTop", { value: 64, configurable: true });
      visualViewport.dispatchEvent(new Event("resize"));
    }""")
    frame.locator("#mfpPreviewMemory").click()
    edit = frame.locator("#mfpEditMemory")
    expect(edit).to_be_visible()
    box = edit.bounding_box()
    assert box["height"] >= 44 and box["y"] + box["height"] <= page.viewport_size["height"]
    edit.click()
    expect(frame.locator("#mfpWriteHeading")).to_be_focused()


def cookie_free_companion_handles_rate_limit(page):
    calls = []

    def ai(route):
        assert "cookie" not in route.request.all_headers()
        payload = route.request.post_data_json
        assert set(payload) == {"action", "text", "turns"}
        calls.append(payload)
        if len(calls) == 1:
            route.fulfill(status=429, content_type="text/plain", body="Too Many Requests")
            return
        start = payload["text"].index("白石头")
        route.fulfill(json={
            "status": "ok", "question": "那颗白石头在哪里？",
            "cues": [{"text": "白石头", "start": start, "end": start + 3}],
        })

    page.route(API, ai)
    frame = open_composer(page)
    start = frame.locator("[data-companion-start]")
    assert page.context.cookies() == []
    assert calls == []

    start.click()
    expect(frame.locator("[data-companion-status]")).to_contain_text("陪伴请求较密")
    expect(frame.locator("#mfpMemoryContent")).to_have_value(STORY)
    expect(start).to_have_text("继续陪伴")
    assert len(calls) == 1

    page.context.add_cookies([{"name": "obsolete", "value": "synthetic", "url": ORIGIN}])
    start.click()
    expect(frame.locator("#mfpCompanionQuestion")).to_have_text("那颗白石头在哪里？")
    expect(frame.locator("input[type=password]")).to_have_count(0)
    assert len(calls) == 2 and calls[0] == calls[1]
    frame.locator("[data-companion-stop]").click()
    plant(frame, STORY)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"))
    for test, width, height in [
        (eight_rounds_and_persistence, 375, 812),
        (skip_and_restore_committed_input, 320, 640),
        (read_failure_then_continue, 412, 839),
        (late_response_is_discarded, 1280, 800),
        (resonance_lifecycle, 375, 812),
        (resonance_storage_upgrade_and_cap, 320, 640),
        (optional_image_and_memory_dates, 320, 640),
        (failed_photo_write_saves_text, 375, 812),
        (protected_api_degrades_without_blocking_planting, 390, 844),
        (viewport_recovery_keeps_review_buttons_reachable, 375, 812),
        (cookie_free_companion_handles_rate_limit, 390, 844),
    ]:
        page = browser.new_page(viewport={"width": width, "height": height}, has_touch=width < 500)
        page.context.route("**/*", lambda route: (
            route.fallback() if route.request.url.startswith(ORIGIN + "/") else route.abort()
        ))
        page_errors = []
        session_requests = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on("request", lambda request: session_requests.append(request.url)
                if urlsplit(request.url).path == "/api/reviewer-session" else None)
        test(page)
        frame = page.frame_locator(".forest-frame")
        assert frame.locator("html").evaluate("root => root.scrollWidth <= root.clientWidth")
        expect(frame.locator("body")).not_to_contain_text(
            re.compile(r"DeepSeek|评审访问|评审登录|退出评审|第三方\s*AI\s*服务", re.IGNORECASE))
        assert not page_errors, page_errors
        assert not session_requests, session_requests
        page.close()
        print(f"PASS {test.__name__} {width}×{height}", flush=True)
    browser.close()
