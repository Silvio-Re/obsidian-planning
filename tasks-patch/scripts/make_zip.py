#!/usr/bin/env python3
"""Build tasks-duration-suggest-v<version>.zip with a top-level tasks-duration-suggest/ folder."""
import os
import sys
import zipfile

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
version = sys.argv[1] if len(sys.argv) > 1 else "1.3.1"
out = os.path.join(root, f"tasks-duration-suggest-v{version}.zip")

files = [
    "main.js",
    "main.ts",
    "manifest.json",
    "README.md",
    "package.json",
    "LICENSE",
    "tsconfig.json",
    "esbuild.config.mjs",
    "test.js",
    "scripts/obsidian-stub.js",
    "scripts/make_zip.py",
    "src/main.ts",
    "src/obsidian.d.ts",
]

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(os.path.join(root, f), f"tasks-duration-suggest/{f}")

print(out)
