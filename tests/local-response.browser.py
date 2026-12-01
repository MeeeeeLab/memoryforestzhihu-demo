"""Run against the built app, for example python3 tests/local-response.browser.py http://127.0.0.1:4383."""

import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ORIGIN = sys.argv[1].rstrip("/")
assert urlsplit(ORIGIN).hostname in {"localhost", "127.0.0.1", "::1"}
SCREENSHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
ORIGINAL = "外婆家的那口井"
REPLY = "河堤上等船的傍晚"
BODY = "我跟着奶奶踩过湿漉漉的石阶，在河堤上等最后一班渡船。"


def frame_of(page):
    return page.frame_locator(".forest-frame")


def read(frame, tree_id):
    tree = frame.locator(f'[data-pick="{tree_id}"]')
    touch = frame.locator("html").evaluate("() => navigator.maxTouchPoints > 0")
    action = "tap" if touch else "click"
    if not frame.locator(f'.mfp-tree.is-active[data-tree="{tree_id}"]').count():
        getattr(tree, action)()
    getattr(frame.locator("#mfpTag"), action)()
    expect(frame.locator("#mfpPhone")).to_have_attribute("data-state", "read")


def open_response(frame):
    frame.locator("#mfpCta").click()
    expect(frame.locator("#mfpWriteHeading")).to_be_focused()


def plant(frame):
    frame.locator("#mfpPreviewMemory").click()
    frame.locator("#mfpPlantMemory").evaluate("b => { b.click(); b.click(); }")
    expect(frame.locator("#mfpPlantResult")).to_have_text("回忆树已种下。")


def memories(frame):
    return frame.locator("html").evaluate("""async () => {
      const { getAllTrees } = await import('./src/scripts/tree-store.js');
      return getAllTrees();
    }""")


def verify(browser, width, height):
    mobile = width < 500
    context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile)
    context.add_init_script("localStorage.setItem('memory-forest:welcome-completed', '1')")
    page = context.new_page()
    errors = []
    calls = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    def mock_api(route):
        payload = route.request.post_data_json
        calls.append(payload)
        if payload.get("action") != "ask":
            route.abort()
            return
        cue = "湿漉漉的石阶"
        start = BODY.index(cue)
        route.fulfill(json={"status": "ok", "question": None if payload["turns"] else "那时你还记得什么声音？",
                            "cues": [{"text": cue, "start": start, "end": start + len(cue)}]})

    page.route(f"{ORIGIN}/api/memory-cues", mock_api)
    page.goto(f"{ORIGIN}/forest")
    frame = frame_of(page)
    expect(frame.locator(".mfp-hit")).to_have_count(4)
    read(frame, "t1")
    open_response(frame)
    expect(frame.locator("#mfpWriteSource")).to_have_text(f"回应《{ORIGINAL}》")
    expect(frame.locator("#mfpMemoryContent")).to_have_value("")
    frame.locator("#mfpMemoryTitle").fill(REPLY)
    frame.locator("#mfpMemoryContent").fill(BODY)
    expect(frame.locator("#mfpDraftStatus")).to_contain_text("草稿已保存")
    # Reload the iframe's own URL, which preserves the response source in its hash.
    next(child for child in page.frames if "/forest-preview/" in child.url).evaluate("location.reload()")
    expect(frame.locator("#mfpMemoryContent")).to_have_value(BODY)
    expect(frame.locator("#mfpWriteSource")).to_contain_text(ORIGINAL)
    frame.locator("#mfpComposeBack").click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text(ORIGINAL)
    expect(frame.locator("#mfpCta")).to_be_focused()
    frame.locator("#mfpClose").click()

    # Generic and source-specific drafts cannot replace each other.
    frame.locator("#mfpPlant").click()
    expect(frame.locator("#mfpWriteSource")).to_be_hidden()
    expect(frame.locator("#mfpMemoryTitle")).to_have_value("")
    frame.locator("#mfpMemoryTitle").fill("松树下")
    frame.locator("#mfpMemoryContent").fill("我在松树底下等雨停。")
    plant(frame)
    assert "sourceStoryId" not in memories(frame)[0]
    assert frame.locator(".mfp-response-bridge").count() == 0

    page.evaluate("localStorage.setItem('memory-forest:resonance-consent-v1', 'yes')")
    page.goto(f"{ORIGIN}/forest")
    read(frame, "t1")
    open_response(frame)
    expect(frame.locator("#mfpMemoryContent")).to_have_value(BODY)
    if not mobile:
        frame.locator("[data-companion-start]").click()
        expect(frame.locator("#mfpCompanionQuestion")).to_have_text("那时你还记得什么声音？")
        frame.locator("[data-companion-skip]").click()
        expect(frame.locator("[data-companion-status]")).to_contain_text("陪伴已结束")
        expect(frame.locator("#mfpMemoryContent")).to_have_value(BODY)
    frame.locator("#mfpPreviewMemory").click()
    expect(frame.locator("#mfpReviewSource")).to_contain_text(ORIGINAL)
    expect(frame.locator("#mfpReviewContent")).to_have_text(BODY)
    frame.locator("#mfpEditMemory").click()
    plant(frame)
    records = memories(frame)
    assert len(records) == 2 and all(record["isPrivate"] for record in records)
    response = next(record for record in records if record["title"] == REPLY)
    assert response["sourceStoryId"] == "story-t1" and response["content"] == BODY
    tree = frame.get_by_role("button", name=f"记忆树：{REPLY}")
    response_id = tree.get_attribute("data-pick")
    expect(frame.locator(".mfp-response-bridge")).to_have_attribute("data-rel", f"t1-{response_id}")
    expect(frame.locator(".mfp-resonance-target")).to_have_count(0)
    assert frame.locator("html").evaluate("e=>e.scrollWidth<=e.clientWidth")
    for pair_id in ("t1", response_id):
        box = frame.locator(f'[data-pick="{pair_id}"]').bounding_box()
        assert box["x"] + box["width"] >= 44 and box["x"] <= width - 44
    page.goto(f"{ORIGIN}/my-forest")
    expect(frame.locator(".mfp-response-bridge")).to_have_count(1)
    if SCREENSHOTS and width != 320:
        frame.locator(f'[data-pick="{response_id}"]').click()
        expect(frame.locator(".mfp-response-bridge")).to_have_class("mfp-response-bridge is-lit")
        page.screenshot(path=SCREENSHOTS / f"mf016-pair-{width}.png", full_page=not mobile, animations="disabled")
    read(frame, response_id)
    expect(frame.locator("#mfpSheetKicker")).to_have_text("我的回应")
    frame.get_by_role("button", name=f"读原来的故事《{ORIGINAL}》").click()
    expect(frame.locator("#mfpSheetKicker")).to_have_text("精选原故事")
    expect(frame.locator("#mfpPrivateActions")).to_be_hidden()
    frame.get_by_role("button", name=f"读回应《{REPLY}》").click()
    expect(frame.locator("#mfpSheetText")).to_have_text(BODY)

    page.goto(f"{ORIGIN}/forest")
    expect(frame.locator(".mfp-hit")).to_have_count(4)
    expect(tree).to_have_count(0)
    read(frame, "t1")
    frame.get_by_role("button", name=f"读本机回应《{REPLY}》").click()
    expect(frame.locator("#mfpSheetTitle")).to_have_text(REPLY)
    if SCREENSHOTS and width == 390:
        page.screenshot(path=SCREENSHOTS / f"mf016-reading-{width}.png", animations="disabled")

    stranger = browser.new_page()
    stranger.add_init_script("localStorage.setItem('memory-forest:welcome-completed', '1')")
    stranger.goto(f"{ORIGIN}/forest")
    other_frame = frame_of(stranger)
    read(other_frame, "t1")
    expect(other_frame.locator(".mfp-local-response")).to_have_count(0)
    assert memories(other_frame) == []
    stranger.close()

    frame.locator("#mfpDeleteTree").click()
    frame.locator("#mfpConfirmDelete").click()
    expect(frame.locator(".mfp-hit")).to_have_count(1)
    expect(frame.locator(".mfp-response-bridge")).to_have_count(0)
    assert len(memories(frame)) == 1
    page.goto(f"{ORIGIN}/forest")
    read(frame, "t1")
    expect(frame.locator("#mfpSheetTitle")).to_have_text(ORIGINAL)
    expect(frame.locator(".mfp-local-response")).to_have_count(0)
    assert not errors, errors
    if mobile:
        assert not calls, calls
    else:
        assert len(calls) == 2 and all(
            set(call) == {"action", "text", "turns"} and call["action"] == "ask" and call["text"] == BODY
            for call in calls
        ), calls
        assert calls[1]["turns"][0]["answer"] is None
    context.close()
    print(f"PASS {width}×{height}: draft, private planting, dual reading, refresh, isolation, deletion", flush=True)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"))
    if SCREENSHOTS:
        SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    for viewport in [(320, 640), (390, 844), (1280, 960)]:
        verify(browser, *viewport)
    browser.close()
