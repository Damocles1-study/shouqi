#!/bin/bash
set -eu
# Build inside a fresh temporary directory. No GUI, user image input or network.
exec /usr/bin/python3 -I -B -S -X utf8 - "$0" "$@" <<'PY'
import pathlib, platform, subprocess, sys, tempfile
here = pathlib.Path(sys.argv[1]).resolve().parent
args = sys.argv[2:]
if args and (len(args) != 2 or args[0] != "--sample" or pathlib.Path(args[1]).suffix.lower() != ".png"):
    raise SystemExit("usage: test-ocr.sh [--sample NEW.png]")
with tempfile.TemporaryDirectory(prefix="shouqi-ocr-") as tmp:
    binary = tmp+"/check"
    for src in ("OCR.swift", "TestOCR.swift"):
        (pathlib.Path(tmp)/src).write_bytes((here/src).read_bytes())
    subprocess.run(["xcrun","swiftc","-target",platform.machine()+"-apple-macos13.0",
                    "-module-cache-path",tmp+"/modules","-parse-as-library",
                    tmp+"/OCR.swift",tmp+"/TestOCR.swift","-o",binary],check=True)
    sys.exit(subprocess.run([binary,*args],timeout=120).returncode)
PY
