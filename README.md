# Valhalla

A little network of our own. One ESP32 hosts a Wi-Fi access point, captive portal and browser chat. The board runs the HTTP server, WebSockets, credentials, permissions, room directory and in-memory message history. No external service, phone app or internet connection is required during use.

Valhalla uses **open Wi-Fi**. Anyone nearby can join the network. Chat requires a guest invitation or administrator code. The HTTP prototype transmits both codes and messages in cleartext. Use disposable credentials. The [trusted HTTPS build](SECURITY.md) requires a certificate and local root trust. Neither build provides end-to-end encryption.

## Try the interface on a computer

From this folder, run the following with Python 3.11 or newer.

```sh
python tools/preview.py
```

Open [the simulator](http://127.0.0.1:8080/). Choose a username and any dummy code. The orange simulation banner toggles a brief disconnection. Try the sample conversations, create a room or use `preview` as the sample room code. You have simulated administrator access. Reload to reset. Press Ctrl+C to stop. This preview uses synthetic data, skips authentication and never contacts the board. Its script lives outside the upload directory.

## Set up a board

Use a standard ESP32-WROOM-32 development board with 4 MB flash, a USB data cable and a computer. No PSRAM is required by design. Other ESP32 families may need a different platform, partition table or pin settings. See the [physical USB test results](docs/TESTING.md) for the tested chip and remaining checks. Uploading replaces the existing application and filesystem. Back up anything you need first.

### 1. Install the tools

Install Python 3.11 and Git, then open a terminal in the repository. On Windows use PowerShell. On macOS or Linux replace the activation line with `source .venv/bin/activate`. If a virtual environment already exists, simply activate it. Alternatively use the PlatformIO IDE extension in VS Code and its PlatformIO terminal.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install platformio==6.2.0
pio device list
```

The first build downloads the pinned platform and ArduinoJson. Internet access is needed on the build computer for missing packages. Note the USB serial port that appears when you connect the board. Replace `COM5` in every example with that port, such as `COM7` or `/dev/ttyUSB0`. A USB serial adapter name alone does not identify your board.

### 2. Compile and upload

These commands build the HTTP variant. To use HTTPS, follow [the certificate and trusted build instructions](SECURITY.md) instead, then continue with USB setup.

```powershell
pio run -e esp32dev
pio run -e esp32dev -t buildfs
pio run -e esp32dev -t upload --upload-port COM5
pio run -e esp32dev -t uploadfs --upload-port COM5
```

`upload` writes the firmware. `uploadfs` writes the entire LittleFS image. Repeat the latter after website changes. Keep the same environment for both commands. Close all serial monitors during uploads. If connection stalls, hold BOOT while connecting and release when writing starts. Reset with EN after uploading.

### 3. Provision once over USB

```powershell
python tools/setup.py COM5
```

On first boot, including the first upgrade from password-protected Wi-Fi, the board waits for two new codes over USB. Press Enter to generate a six-digit guest invitation and a separate random admin code. Alternatively choose different codes with 6–63 characters for guests and 16–63 for admins. Use printable ASCII without spaces. Save both in a private password manager. The generator prints new values only on your local terminal. Avoid terminal recording and clear scrollback afterward.

| Secret | Who needs it |
| --- | --- |
| Invite | Guests signing in on the welcome page |
| Admin | The trusted operator, used in place of the guest code |

The setup script waits for a board prompt before sending secrets. Wait for confirmation and reset if necessary. Credentials persist across ordinary uploads in NVS. The troubleshooting section covers lost credentials.

### 4. Join the network

1. Join **Valhalla** without a Wi-Fi password. If your device remembers the old secured network, forget it and reconnect. Stay connected when the device reports no internet.
2. A supported captive portal may open automatically. Otherwise open [192.168.4.1](http://192.168.4.1/) in a regular browser. Use [HTTPS](https://192.168.4.1/) for a provisioned trusted build. Never dismiss a certificate warning.
3. Choose a unique username of 2–16 ASCII letters, digits or underscores. Enter the guest invitation or the administrator secret. Select **Join Valhalla**.
4. Start in General. Select a person for a direct conversation. Use **+** beside Rooms to create or join a room. Share the generated room code privately. The room code is distinct from the initial network invitation.
5. Select the conversation title for details. Owners can rotate invitations, delete their room or change the timer for future messages. The owner signing out or expiring closes that room. Administrators manage General's timer. Disappearing messages cannot prevent copies.
6. Use your profile for display name, status and avatar colour. Settings control type size, spacing, locally generated sounds, motion and nine ASCII themes. On a phone, use the menu at the top left.
7. Look for **Administration** after signing in with the admin secret. Refresh the live counts and memory readings, revoke a session, manage rooms, clear history, restart or rotate credentials. Saving a secret restarts the board and clears conversations. A kicked user who knows the guest code can return.

## Capacity and behavior

| Resource | Limit or behavior |
| --- | --- |
| Radio and sessions | Up to 8 associated devices. 6 HTTP sessions or 2 HTTPS sessions including reconnect reservations. Actual capacity depends on free RAM and browser sockets. |
| Rooms | General plus 4 private rooms. Owner chooses a cap from 2 up to the session limit. |
| Messages | 384 UTF-8 bytes each, 1024-byte maximum incoming JSON frame, 32 most recent messages shared across conversations. |
| Profiles | Display name and room name 24 bytes, status 48 bytes, description 80 bytes. Emoji can take multiple bytes. |
| Time | +HH:MM:SS is device uptime at send, with no wall-clock claim. A check mark means the board accepted the send. It does not establish that someone read it. |
| Expiry | Off, 30 seconds, 1, 5, 30 or 60 minutes. Reboot clears all history and private rooms. |
| Sessions | 2 hours maximum, 3 minutes reserved while disconnected. Reconnect in the same tab. Only trusted HTTPS attempts restoration across reloads. |
| Flash | App partition 0x2F0000 bytes and LittleFS 0x100000 bytes. No OTA slot. |

## Layout and customization

* `src/main.cpp` starts Wi-Fi and wildcard DNS. `src/web.cpp` handles captive probes, streams only allowlisted LittleFS files and validates the WebSocket handshake. `src/security.cpp` provisions credentials. `src/chat.cpp` owns the bounded chat state and command handler.
* `include/device.h` contains the network name, version and caps. The numeric address is also used in networking, origin checks and browser security policy. Change those together if adapting the network.
* `data/index.html`, `style.css`, `app.js` and `art.js` form one browser application. Change CSS variables for colours and typography. The Alpine scene uses a grid of text cells. Edit the peak coordinates, cabin rows and ink classes in `fjord`. Other themes use the ridge sampler in `paint`. Test both widths before uploading. No image files, web fonts or external scripts are required.
* [Protocol notes](docs/PROTOCOL.md), [tests](docs/TESTING.md) and [security assumptions](SECURITY.md) cover the technical details.

PlatformIO is the supported build path. The Arduino IDE alternative is unverified. Use Arduino-ESP32 2.0.17, ArduinoJson 6.21.5, ESP32 Dev Module and 4 MB flash. Copy the source and header files into one sketch directory alongside an empty matching .ino, `partitions.csv` and `data`. Select a matching custom partition and LittleFS uploader with offset 0x300000. The IDE does not use platformio.ini, its dependency pins or the trusted build flag automatically. Prefer the PlatformIO commands above if the uploader cannot verify the partition layout.

## Troubleshooting

* **No network** — Check power, USB setup, firmware and filesystem uploads. Open `pio device monitor -b 115200 --port COM5` after provisioning. Missing or unreadable TLS files stop the secure server. Never paste secrets into the monitor.
* **No pop-up or stuck connecting** — Use the numeric address in a full browser, stay on local Wi-Fi and check VPN or cellular routing. Captive browser WebSocket and storage support varies. HTTPS-only probes cannot be redirected transparently. If the AP is full, close unused tabs and allow stale sessions to expire.
* **Username already taken after reload** — HTTP cannot restore a lost tab token. Wait three minutes after disconnect or ask the administrator to revoke the session.
* **Upload failure** — Check the USB cable, serial driver and port. Close other programs holding the port. Verify that the chip is a standard ESP32 and the configured flash is 4 MB.
* **Lost credentials** — With physical access and a verified backup, `pio run -e esp32dev -t erase --upload-port COM5` erases the entire chip, including all credentials and files. Upload both images again and repeat USB setup.
* **Build download failure** — Verify that the PlatformIO registry and mirrors are reachable from the build machine. A successful browser preview cannot validate the ESP32 toolchain. See [test procedures](docs/TESTING.md).
