"""One-time setup over a physically trusted USB cable."""
import json
import secrets
import sys
import time
from getpass import getpass

import serial


def provision(port):
    keys = {}
    for key in ("wifi", "invite", "admin"):
        while True:
            value = getpass(f"New {key} secret (Enter to generate): ")
            if not value:
                value = secrets.token_urlsafe(20)
                print(f"Save your {key} secret now: {value}")
            elif value != getpass("Repeat to confirm: "):
                print("Entries differ.")
                continue
            if (16 <= len(value) <= 63 and all(33 <= ord(c) <= 126 for c in value)
                    and value not in keys.values()):
                keys[key] = value
                break
            print("Use different secrets with 16–63 printable ASCII characters, no spaces.")
    input("Store all three securely. Press Enter to provision the connected board.")
    with serial.Serial(port, 115200, timeout=1) as board:
        deadline = time.monotonic() + 30
        sent = False
        while time.monotonic() < deadline:
            line = board.readline().strip()
            if line == b"Valhalla needs USB setup" and not sent:
                board.write(json.dumps(keys).encode() + b"\n")
                sent = True
            if line == b"Valhalla configured":
                print("Saved. Connect to Valhalla.")
                return
    sys.exit("No confirmation. Check port, firmware and whether setup already ran.")


if __name__ == "__main__":
    provision(sys.argv[1])
