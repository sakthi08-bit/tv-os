#!/usr/bin/env python3
"""NovaTV OS HDMI-CEC Bridge: translates TV remote CEC keypresses into backend remote commands."""

import re
import subprocess
import sys
import time
import requests

BACKEND_URL = "http://127.0.0.1:3000/api/cec/key"

KEY_MAP = {
    "up": "nav:up",
    "down": "nav:down",
    "left": "nav:left",
    "right": "nav:right",
    "select": "nav:select",
    "exit": "nav:back",
    "return": "nav:back",
    "root menu": "nav:home",
    "setup menu": "nav:menu",
    "play": "media:playpause",
    "pause": "media:playpause",
    "stop": "media:stop",
    "rewind": "media:rewind",
    "fast forward": "media:forward",
    "volume up": "volume:up",
    "volume down": "volume:down",
    "mute": "volume:mute",
}

PATTERN = re.compile(r"key pressed:\s+([a-zA-Z0-9 ]+?)(?:\s+\(|$)", re.IGNORECASE)


def main():
    while True:
        try:
            proc = subprocess.Popen(
                ["cec-client", "-t", "p", "-d", "8"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                bufsize=1,
            )
            assert proc.stdout is not None
            for line in proc.stdout:
                match = PATTERN.search(line)
                if match:
                    key_name = match.group(1).strip().lower()
                    cmd = KEY_MAP.get(key_name)
                    if cmd:
                        try:
                            requests.post(BACKEND_URL, json={"type": cmd}, timeout=1.0)
                        except requests.RequestException:
                            pass
            proc.wait()
        except FileNotFoundError:
            print("cec-client not found; exiting", file=sys.stderr)
            sys.exit(0)
        except Exception:
            pass
        time.sleep(3)


if __name__ == "__main__":
    main()
