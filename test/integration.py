"""Connect three copies of the production JS to the real host-built dispatcher."""
from pathlib import Path
from subprocess import Popen, PIPE
import sys
from playwright.sync_api import sync_playwright, expect

base = "http://192.168.4.1"
sockets = {}
errors = []


def assets(route):
    path = route.request.url.removeprefix(base) or "/"
    if path == "/":
        path = "/index.html"
    if path not in ("/index.html", "/app.js", "/style.css", "/art.js"):
        return route.abort()
    route.fulfill(path=Path("data") / path[1:])


def attach(ws):
    number = len(sockets) + 1
    sockets[number] = ws

    def dispatch(message):
        backend.stdin.write(str(number) + message + "\n")
        backend.stdin.flush()
        for line in backend.stdout:
            if line.strip() == ".":
                return
            sockets[int(line[0])].send(line[1:].strip())
        raise RuntimeError("Host dispatcher stopped")

    ws.on_message(dispatch)


def open_client(name, admin=False):
    page = browser.new_page()
    page.set_default_timeout(4000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", assets)
    page.route_web_socket("**/ws", attach)
    page.goto(base)
    page.fill("#username", name)
    if admin:
        page.fill("#secret", "integration-wrong")
        page.click("#enter")
        expect(page.locator("#loginError")).to_contain_text("did not work")
    page.fill("#secret", "integration-admin" if admin else "integration-guest")
    page.click("#enter")
    expect(page.locator("#chat")).to_be_visible()
    return page


def send(page, text):
    page.fill("#text", text)
    page.click("#compose button")
    expect(page.locator("#text")).to_have_value("")


with Popen([sys.argv[1], "bridge"], stdin=PIPE, stdout=PIPE,
           encoding="utf-8") as backend, sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    ada, bob, cat = open_client("Ada", True), open_client("Bob"), open_client("Cat")
    send(ada, "Welcome 🌅")
    for page in (ada, bob, cat):
        expect(page.locator("#history")).to_contain_text("Welcome")
    bob.locator("#people button").filter(has_text="Ada").click()
    send(bob, "Private test")
    expect(ada.locator(".badge").first).to_be_visible()
    ada.locator("#people button").filter(has_text="Bob").click()
    expect(ada.locator("#history")).to_contain_text("Private test")
    ada.click("#addRoom")
    ada.get_by_label("New room name").fill("Cabin")
    ada.get_by_text("Create room", exact=True).click()
    code = ada.inner_text("#controls code")
    ada.click("#closeModal")
    bob.click("#addRoom")
    bob.get_by_label("Room invitation").fill(code)
    bob.get_by_text("Join room", exact=True).click()
    expect(bob.locator("#title")).to_contain_text("Cabin")
    send(bob, "<b>test</b>")
    expect(ada.locator("#history")).to_contain_text("<b>test</b>")
    assert cat.evaluate("messages.length===1 && model.rooms.length===1")
    expect(cat.locator("#admin")).to_be_hidden()
    ada.click("#admin")
    expect(ada.locator("#controls")).to_contain_text("3 sessions")
    ada.on("dialog", lambda d: d.accept())
    ada.get_by_text("Revoke @Bob").click()
    expect(bob.locator("#join")).to_be_visible()
    assert not errors, errors
    browser.close()
    backend.stdin.close()
    print("Three-browser integration checks passed")
