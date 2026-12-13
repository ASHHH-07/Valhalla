# Valhalla security model

**The HTTP build is a local-network prototype.** Use it only with trusted participants and disposable secrets. Never reuse passwords from another service. Anyone able to modify HTTP traffic can change the downloaded web app. Anyone who can observe that traffic can read the login, session token and messages. This includes administrator commands. Use the trusted build for deployments, including administrator access.

## What is protected

* The [ESP32 access point](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html#softap) is open. There is no Wi-Fi password or link encryption. Anyone in range can connect, occupy station slots, or try to observe traffic. Use [trusted TLS](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html) to protect login codes and messages in transit.
* A separate shared invitation grants a guest session. A separate administrator secret grants management privileges. Usernames are temporary handles. A display name is editable and can be imitated. Confirm identities out of band. A revoked user who still knows the invitation can return under a new session. Rotate the invitation to exclude them.
* The server checks the numeric host and precise WebSocket origin, binds a connection to its own authenticated session, authorizes each operation, and derives authorship and delivery recipients from server state. Origin checking limits browser attacks. Non-browser clients can supply an Origin header and still need credentials. See the [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
* Each room has a random 128-bit bearer invitation and an owner. Joining grants access to remaining room history. Rotating the code prevents future use of the old code. Current members remain. An administrator can manage any room and rotate its code, but receives messages only as a member. DMs require two live participants for sending. There is no offline delivery guarantee.
* Tokens use 24 random bytes, rotate on resume, expire after two hours or 180 seconds disconnected, and are invalidated on logout, kick or reboot. HTTP keeps them in page memory only. Trusted HTTPS can use tab session storage. A stolen token can be replayed before expiry or rotation. Increasing message sequence numbers suppress repeated sends within one session. They do not authenticate the network.
* Login and room-code attempts share a per-IP budget of five per minute with ten fixed slots. Password checks run serially off the HTTP task. Each connection permits twelve frames per uptime second. An authenticated session can send eight messages per ten-second window. These limits cannot prevent radio jamming, connection starvation, deliberate IP changes or all denial of service.
* NVS stores salted PBKDF2-HMAC-SHA256 verifiers for the administrator and guest codes. The first successful USB setup after upgrading retires the old configuration record. Deletion does not securely erase flash. Each verifier has a 16-byte salt, 32-byte output and 12,000 iterations. This is a constrained-device compromise below [OWASP password-storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). The default six-digit guest code is easy to share and weak against offline guessing. Use a longer random invitation for stronger access control. Keep the admin code unique and at least 16 characters long.
* Assume physical access can expose flash, NVS and any TLS key. There is no flash encryption or secure boot provisioned by this project. Use a trusted USB machine. Restrict access to filesystem images, backups, serial ports and the board.

## Trusted HTTPS mode

Use an isolated local CA you control, or ask your network administrator for a server certificate with the IP subject alternative name `192.168.4.1`. The example below uses OpenSSL 3 from the project root. Keep the CA key encrypted and offline. Use a dedicated CA only for this project. Anyone controlling a trusted CA can issue other certificates. Avoid installing a development CA on shared devices.

```sh
mkdir private
mkdir data/private
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -days 365 -sha256 -keyout private/ca.key -out private/ca.crt -subj "/CN=Valhalla Local Root" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign"
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -noenc -keyout data/private/server.key -out private/server.csr -subj "/CN=192.168.4.1"
```

Save the following text as `private/server.ext`.

```ini
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=IP:192.168.4.1
```

```sh
openssl x509 -req -in private/server.csr -CA private/ca.crt -CAkey private/ca.key -CAcreateserial -out data/private/server.pem -days 90 -sha256 -extfile private/server.ext
openssl verify -CAfile private/ca.crt -verify_ip 192.168.4.1 data/private/server.pem
openssl x509 -in private/ca.crt -noout -fingerprint -sha256
pio run -e trusted
pio run -e trusted -t upload --upload-port COM5
pio run -e trusted -t uploadfs --upload-port COM5
```

Only the leaf certificate and unencrypted device key belong in `data/private`. The server reads those files at boot and serves only the four named website files. PEM size limits are 4095 and 2047 bytes respectively. Keep the CA, its key and all other files outside `data`. Both private folders are Git-ignored. Files in `data` are included in every filesystem build, including HTTP. Remove the device key from that folder before packaging an HTTP-only image. Do not distribute a personalized image.

Install only the public root certificate on each participating device through a trusted transfer such as USB. Compare its SHA-256 fingerprint independently before enabling trust. Use the platform's trusted root store and enable website trust if required. Check device time and visit [the HTTPS address](https://192.168.4.1/) in a full browser. Do not proceed past a certificate warning. Fix trust, the IP SAN, expiry or time first. Renew before expiry, revoke trust if a key is lost, and remove the root when retiring the network. HTTPS mode uses port 80 only for a discovery redirect. Unrelated HTTPS sites will not have matching certificates. The board never impersonates them.

## What remains visible

The board processes cleartext, including under TLS. There is **no end-to-end encryption**. An authenticated group protocol would need a reviewed client library, independently verifiable identities, authenticated key distribution, key changes on membership changes, replay handling and a trusted client distribution channel. Browser code delivered by a compromised board could steal keys. This project leaves E2EE for a separately reviewed client design.

Messages and rooms live in RAM. Timers remove messages from the ring and connected UI on a best-effort basis. They are not secure erasure. Suspended tabs, browser memory, copied content, screenshots, and recipient devices can retain messages. The board does not write history to flash or print chat payloads. The web app stores appearance preferences locally. It has no analytics or external runtime requests.
