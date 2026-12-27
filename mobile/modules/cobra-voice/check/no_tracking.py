"""Fails when a built app can still report its use to Google: no_tracking.py <apk>"""
import sys
import zipfile

apk = zipfile.ZipFile(sys.argv[1])
found = []
closed = 0
for name in apk.namelist():
    data = apk.read(name)
    if name.endswith(".so"):
        closed += b"https://127.0.0.1:9/no-tracking" in data
        if b"play.googleapis.com/log" in data:
            found.append(name)
    elif name == "AndroidManifest.xml" and ("CctBackendFactory".encode("utf-16-le") in data or b"CctBackendFactory" in data):
        found.append(name)
print("closed in", closed, "libraries; still open in", found)
sys.exit(1 if found or not closed else 0)
