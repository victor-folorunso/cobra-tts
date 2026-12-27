"""Uses the finished Android app the way a person does, on the emulator that is on.

app.py <apk> <folder for screenshots>: installs Cobra, downloads the small voice, plays the
welcome text and goes home while it reads.
"""
import html, re, subprocess, sys, time

import uiautomator2 as u2  # reads the screen while things on it move

APK, OUT = sys.argv[1:3]
APP = "com.wonderperk.cobratts"


def adb(*args):
    return subprocess.run(["adb", *args], capture_output=True, timeout=120).stdout


def shell(command):
    return adb("shell", command).decode(errors="replace")


def screen():
    """What is on the screen: (text, middle x, middle y)."""
    found = []
    for node in re.findall(r"<node [^>]*>", phone.dump_hierarchy()):
        words = [html.unescape(w) for w in re.findall(r'(?:text|content-desc)="([^"]*)"', node) if w]
        a, b, c, d = map(int, re.search(r'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"', node).groups())
        found += [(w, (a + c) // 2, (b + d) // 2) for w in words]
    return found


def picture(name):
    with open(f"{OUT}/{name}.png", "wb") as f:
        f.write(adb("exec-out", "screencap", "-p"))


def fail(why):
    picture("failed")
    print("APP BROKEN:", why, "| on screen:", [w for w, _, _ in screen()][:40])
    sys.exit(1)


def alive():
    crash = shell("logcat -d -b crash")
    if APP in crash or not shell(f"pidof {APP}").strip():
        print(crash[-6000:])
        fail("Cobra is not running")


def wait_for(pattern, seconds, tap=False):
    end = time.time() + seconds
    while time.time() < end:
        alive()
        for words, x, y in screen():
            if re.search(pattern, words):
                if tap:
                    shell(f"input tap {x} {y}")
                return words
        time.sleep(1)
    fail(f"'{pattern}' did not appear in {seconds} s")


def playing():
    return re.search(r"state=(?:PLAYING|PlaybackState \{state=(?:PLAYING|3))", shell("dumpsys media_session")) is not None


def wait_playing(seconds):
    end = time.time() + seconds
    while time.time() < end:
        alive()
        if playing():
            return
        time.sleep(1)
    print(shell("dumpsys media_session")[:3000])
    fail("nothing is playing")


phone = u2.connect()
shell("logcat -c")
print(adb("install", "-r", APK).decode())
shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
time.sleep(8)
picture("1-start")
wait_for("Cobra Quick", 60, tap=True)
wait_for("^Download Cobra Quick", 10, tap=True)
print("downloading")
wait_for("Start listening", 400)
picture("2-ready")
wait_for("Start listening", 5, tap=True)
time.sleep(4)
picture("3-library")
wait_for("Welcome to Cobra", 20, tap=True)
wait_playing(60)
time.sleep(6)
picture("4-reading")
print("reading")
wait_for("^Show controls", 30)
picture("4b-reading-hidden")
shell("input keyevent HOME")
time.sleep(15)
alive()
if not playing():
    fail("it stopped when Cobra was minimized")
print("still reading while minimized")
print("engines:", shell("cmd package query-services -a android.intent.action.TTS_SERVICE --brief")[-400:])
shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
time.sleep(2)
if not any(words.startswith("Show controls") for words, _, _ in screen()) and not any(words == "Hide controls" for words, _, _ in screen()):
    fail("the reading controls are gone after coming back")
if any(words.startswith("Show controls") for words, _, _ in screen()):
    wait_for("^Show controls", 5, tap=True)
wait_for("^Pause$", 5, tap=True)
time.sleep(2)
if playing():
    fail("it plays on after Pause")
picture("4c-paused")
wait_for("^Voices$", 20, tap=True)
wait_for("^Pick who reads to you", 15)
time.sleep(2)
picture("5-voices")
wait_for("^Settings$", 20, tap=True)
wait_for("(?i)^reading speed", 15)
time.sleep(2)
picture("6-settings")
wait_for("^Library$", 20, tap=True)
wait_for("^Everything you want read", 15)
wait_for("^Paste$", 10, tap=True)
time.sleep(2)
picture("7-paste")
alive()
print("APP OK")
