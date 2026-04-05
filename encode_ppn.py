"""
encode_ppn.py  –  Converts Porcupine .ppn keyword files to base64 strings
                  and auto-patches porcupine-config.js.

Usage:
  python encode_ppn.py

Put your .ppn files in the same folder:
  radha.ppn          → RADHA_KEYWORD_BASE64
  radhavallabh.ppn   → RADHAVALLABH_KEYWORD_BASE64
"""

import base64, os, re

def encode_file(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")

def patch_config(var_name, b64):
    config_path = "porcupine-config.js"
    with open(config_path, "r", encoding="utf-8") as f:
        content = f.read()
    # Replace  null;  with  "BASE64...";
    pattern = rf'(const {var_name}\s*=\s*)null'
    replacement = rf'\1"{b64}"'
    new_content = re.sub(pattern, replacement, content)
    if new_content == content:
        print(f"  WARNING: Could not find '{var_name}' in porcupine-config.js")
        return
    with open(config_path, "w", encoding="utf-8") as f:
        f.write(new_content)
    print(f"  Patched {var_name} ({len(b64)} chars)")

KEYWORDS = [
    ("radha.ppn",         "RADHA_KEYWORD_BASE64"),
    ("radhavallabh.ppn",  "RADHAVALLABH_KEYWORD_BASE64"),
]

any_found = False
for filename, var_name in KEYWORDS:
    if os.path.exists(filename):
        print(f"Encoding {filename}...")
        b64 = encode_file(filename)
        patch_config(var_name, b64)
        any_found = True
    else:
        print(f"Skipping {filename} (not found)")

if any_found:
    print("\nDone! Reload the app and tap the mic.")
else:
    print("\nNo .ppn files found. Download them from console.picovoice.ai first.")
