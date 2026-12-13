# Reproducing the checks

Run commands from the repository root. Use a disposable network and test credentials. Do not use sensitive conversations in screenshots or logs.

## Recorded results · 13 December 2026

[GitHub Actions run 49138497081](https://github.com/ASHHH-07/Valhalla/actions/runs/49138497081) built commit `891decb` on Linux with the pinned PlatformIO configuration. Both the provisioning and host dispatcher tests passed there. Local Windows PlatformIO downloads timed out, so the following are CI measurements.

| Output | Bytes |
| --- | ---: |
| HTTP firmware.bin | 824,160 |
| HTTPS firmware.bin | 931,184 |
| LittleFS partition image | 1,048,576 |

The filesystem image size is the partition capacity including unused blocks. The four public assets after the sidebar artwork update total 41,593 bytes on the development checkout. Certificates are separate. No working-set or runtime heap measurements have been made.

On Windows, the USB mock, MinGW C++ dispatcher suite, and Playwright integration with three Chrome clients passed. The simulator passed at 320×640, 390×844, 810×850 and 1440×900, including after the artwork update. These are emulated browser viewports.

### Physical USB checks · 13 December 2026

An ESP32-D0WD-V3 revision 3 with 4 MB flash was identified over a CH340 adapter. The complete original flash was backed up and verified against the device. The HTTP images came from [GitHub Actions run 49139653249](https://github.com/ASHHH-07/Valhalla/actions/runs/49139653249), commit `d2d0e63`. The archive, manifest, revision and individual file hashes were checked before programming with Espressif esptool v3.3 at 460800 baud.

| Region | Offset | Bytes | Independent flash verification |
| --- | --- | ---: | --- |
| Bootloader | 0x1000 | 17,536 | Matched |
| Partitions | 0x8000 | 3,072 | Matched |
| Application | 0x10000 | 824,160 | Matched |
| LittleFS | 0x300000 | 1,048,576 | Matched |

The board requested USB setup, confirmed configuration and reported `Valhalla ready`. After a hardware reset it reached the ready state again without another setup prompt. No serial fault or reset appeared during the next 15 seconds. This checks persistence and the startup paths for LittleFS, the AP, DNS and HTTP/WebSockets. It does not establish over-the-air connectivity.

Wi-Fi association, captive discovery, browser access, live authentication, messaging, TLS and long-duration load tests on the physical device remain unverified.

## Automated

```sh
python -m unittest discover -s test
pio run -e esp32dev
pio run -e trusted
pio run -e esp32dev -t buildfs
python -m pip install playwright
python test/browser.py
g++ -std=c++11 -Wall -Itest/host -Iinclude -I.pio/libdeps/esp32dev/ArduinoJson/src test/chat_test.cpp -o chat_test.exe
./chat_test.exe
python test/integration.py ./chat_test.exe
```

The Python tests need Python 3.11, pyserial (installed with PlatformIO) and desktop Chrome for Playwright. The C++ tests require a C++11 compiler and ArduinoJson 6.21.5. If the platform is unavailable, clone that tag from bblanchon/ArduinoJson and use its `src` as the last include directory. No real server or Wi-Fi connection is required by these host tests.

* The USB test checks that provisioning waits for a prompt, generates independent secrets and sends the payload once.
* The C++ dispatcher test uses hardware doubles with synthetic time and credential outcomes. It covers invalid and oversized requests, login gating, guest permissions, room membership, DMs, replies, replay, rate limiting, token rotation, expiry, kick and disappearance.
* The simulator test exercises layout, messages, text-only rendering, replies, rooms, direct chat, settings, admin, disconnect, resume and logout in Chrome at four widths. Look under `test-results` for local screenshots.
* The integration test intercepts browser requests in Playwright. Three production pages share one host C++ dispatcher over a test pipe. It checks a failed login, group and private delivery, invitation membership, HTML treated as text and remote revocation. It replaces sockets, radio, cryptographic verification and ESP32 services. It cannot establish on-board behavior.

## On the board

1. Build both variants and the filesystem. Check the reported RAM and flash totals, verify no partition overflow and record the exact board, flash type and versions.
2. Follow the README for upload and USB setup. Check that a fresh board does not start chat without provisioning. Reset, check for `Valhalla Wi-Fi open` and `Valhalla ready`, confirm the SSID requires no password, and verify that both codes survive. Confirm serial output contains no payload or credential.
3. Disable mobile data, VPN, private DNS and auto-switching for this test. Join from Android, iOS, Windows and macOS where available. Verify wildcard DNS, HTTP connectivity-check redirect and manual access at 192.168.4.1. No external traffic should be needed. Confirm that an arbitrary path or private key path never returns file contents.
4. Test the trusted build separately using SECURITY.md. Verify HTTP redirects to HTTPS. An untrusted device must refuse the certificate. Install the intended root on a test client, validate the URL, then verify WSS. Measure free heap while opening a second browser. Reboot with a missing certificate and verify the board refuses to serve chat.
5. Sign in with two guests and one administrator in HTTP mode. Try incorrect codes, duplicate names and five attempts per minute from one IP. Try a sixth and check rejection. Verify the administrator controls, kick, guest denial, invitation rotation, restart confirmation, password changes and reauthentication.
6. Exchange emoji, newlines and the literal string `<img src=x onerror=alert(1)>`. Confirm no markup executes. Verify typing, unread counts, scrolling while reading older messages, copying, replying and a server echo with an increasing ID. Compare +HH:MM:SS to board uptime.
7. Create a two-member room, rotate its invitation, reject the old code, fill it and reject another participant. Inspect all three clients' WebSocket frames. A nonmember must receive neither private history nor live messages or typing events. Verify DMs are visible to the two participants only. Test the 30-second timer and confirm the original and reply excerpt disappear. Verify clear history, owner logout and reboot.
8. Using a test WebSocket client with the board's exact Origin, send invalid JSON, a binary frame, a 1025-byte frame, a 385-byte message, a duplicated sequence, a guest stats command and a message to an unjoined room. Expect rejection or closure with no unauthorized delivery. Verify a foreign Origin cannot exchange application frames. Send nine messages within ten seconds and check the last is rate limited.
9. Disconnect briefly, reconnect and verify history restoration with a new token. Retry the old token and check rejection. Wait longer than three minutes disconnected, or two hours connected, to verify expiry. Verify logout and reboot invalidate sessions. Suspended mobile tabs may require another login.
10. Exercise four then six HTTP sessions for an hour, with rapid joins, 100+ messages, slow receivers and repeated browser closes. Check minimum heap and responsiveness in Administration, test DNS and verify that only the last 32 messages across all conversations can be replayed. Record any reset or heap trend. Repeat at the lower TLS cap.
11. Check narrow phones, landscape orientation, large fonts, keyboard navigation, reduced motion and soft keyboard visibility. Confirm the composer, dialogs and navigation stay usable without horizontal scrolling. Inspect the network panel for external requests.
