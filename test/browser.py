"""Run from the repository root with Playwright and Chrome installed."""
import sys
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.preview import Preview, ThreadingHTTPServer

out = Path("test-results")
out.mkdir(exist_ok=True)
server = ThreadingHTTPServer(("127.0.0.1", 0), Preview)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    for width, height in [(1440,900),(390,844),(320,640),(810,850)]:
        page = browser.new_page(viewport=dict(width=width,height=height),has_touch=width<780)
        errors = []
        page.on("pageerror",lambda error: (print(error.stack,flush=True),errors.append(str(error))))
        page.set_default_timeout(4000)
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        find = page.locator
        expect(find("#welcome .link")).to_have_text("Simulation")
        page.wait_for_timeout(250)
        assert not errors, errors
        page.screenshot(path=out/f"login{width}.png",full_page=True)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        find("#username").fill("River")
        find("#secret").fill("test")
        find("#enter").click()
        expect(find("article")).to_have_count(2)
        find("#text").fill("<img src=x onerror=alert(1)> 🏔")
        find("#compose button").click()
        expect(find("article")).to_have_count(3)
        expect(find("article img")).to_have_count(0)
        page.wait_for_timeout(250)
        page.screenshot(path=out/f"chat{width}.png")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        find("article").first.hover()
        page.get_by_text("Reply",exact=True).first.click()
        find("#text").fill("See you there")
        find("#compose button").click()
        expect(find("blockquote")).to_have_count(1)

        def navigation(selector):
            if width<780:
                find("#openNav").click()
            find(selector).first.click()

        navigation("#people button")
        expect(find(".empty")).to_be_visible()
        find("#text").fill("Hi Sora")
        find("#compose button").click()
        expect(find("article")).to_have_count(1)
        navigation("#addRoom")
        page.get_by_label("New room name").fill("Hike")
        page.get_by_text("Create room",exact=True).click()
        expect(find("#controls code")).to_be_visible()
        find("#closeModal").click()
        expect(find("#title")).to_contain_text("Hike")
        if width<780 and find("#scrim").is_visible():
            find("#scrim").click(position={"x":width-5,"y":100})
        navigation("#settings")
        page.get_by_role("combobox", name="Landscape").select_option("Ocean")
        page.get_by_text("Save settings").click()
        if width<780:
            page.keyboard.press("Escape")
        navigation("#admin")
        expect(find("#controls")).to_contain_text("free heap")
        assert find("#controls select option").all_text_contents() == ["invite", "admin"]
        expect(find("#controls")).to_contain_text("6–63 characters")
        find("#controls select").select_option("admin")
        expect(find("#controls")).to_contain_text("16–63 characters")
        find("#closeModal").click()
        find("#sim").click()
        expect(find("#chat .link")).to_have_text("Connecting…")
        expect(find("#chat .link")).to_have_text("Simulation")
        navigation("#logout")
        expect(find("#join")).to_be_visible()
        assert not errors,errors
        print("Browser checks passed",width)
        page.close()
    browser.close()
server.shutdown()
