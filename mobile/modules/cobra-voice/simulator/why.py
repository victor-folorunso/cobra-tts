"""Prints where an app crashed, from Apple's crash report (.ips)."""
import json
import sys

report = json.loads(open(sys.argv[1], encoding="utf8").read().split("\n", 1)[1])
print("REPORT", report.get("exception"), report.get("termination"))
print("REPORT", json.dumps(report.get("asi"))[:900])


def frames(items, count):
    for frame in items[:count]:
        image = report["usedImages"][frame["imageIndex"]].get("name", "?")
        print("REPORT  ", image, str(frame.get("symbol", hex(frame["imageOffset"])))[:170], frame.get("symbolLocation", ""))


if report.get("lastExceptionBacktrace"):
    print("REPORT exception thrown at")
    frames(report["lastExceptionBacktrace"], 30)
for number, thread in enumerate(report["threads"]):
    if thread.get("triggered") or number == 0:
        print("REPORT thread", number, thread.get("name") or thread.get("queue"), "crashed" if thread.get("triggered") else "")
        frames(thread["frames"], 45)
