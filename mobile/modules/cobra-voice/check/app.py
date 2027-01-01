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


def film(name):
    """Records the screen until the returned function is called: Google Play asks how Cobra works in the background."""
    going = subprocess.Popen(["adb", "shell", "screenrecord", "--size", "720x1440", "--bit-rate", "3000000", "--time-limit", "150", f"/sdcard/{name}.mp4"])

    def stop():
        shell("pkill -INT screenrecord")
        going.wait(20)
        time.sleep(2)
        adb("pull", f"/sdcard/{name}.mp4", f"{OUT}/{name}.mp4")

    return stop


def controls():
    """Brings the reading controls and the tab bar back when they stepped aside."""
    for _ in range(3):
        if any(words.startswith("Show controls") for words, _, _ in screen()):
            wait_for("^Show controls", 5, tap=True)
            time.sleep(1)
        else:
            return


phone = u2.connect()
# the shape Google Play wants for pictures, with a tidy status bar
shell("wm size 1080x2160")
shell("settings put global sysui_demo_allowed 1")


def tidy():
    for command in ["enter", "clock -e hhmm 0930", "battery -e level 100 -e plugged false", "notifications -e visible false", "network -e mobile hide"]:
        shell(f"am broadcast -a com.android.systemui.demo -e command {command}")


tidy()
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
# the slow emulator may pause between two sentences, so look all the time instead of once
looks = []
for _ in range(25):
    time.sleep(1)
    looks.append(playing())
alive()
print("minimized:", "".join("p" if look else "-" for look in looks))
if not any(looks[-10:]):
    print(shell("dumpsys media_session")[:3000])
    print(shell(f"logcat -d --pid=$(pidof {APP})")[-6000:])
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
wait_for("^Save and listen$", 5)
shell("input keyevent BACK")  # puts the keyboard away, the box stays
time.sleep(2)
BOOKS = [
    """Frankenstein by Mary Shelley, Letter 1

You will rejoice to hear that no disaster has accompanied the commencement of an enterprise which you have regarded with such evil forebodings. I arrived here yesterday, and my first task is to assure my dear sister of my welfare and increasing confidence in the success of my undertaking.""",
    """Pride and Prejudice by Jane Austen

It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.""",
    """Alice in Wonderland by Lewis Carroll

Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do. Once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it.

So she was considering in her own mind, as well as she could, for the hot day made her feel very sleepy, whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.""",
]
for i, book in enumerate(BOOKS):
    wait_for("^Library$", 20, tap=True)
    time.sleep(2)
    if not any(w == "Save and listen" for w, _, _ in screen()):
        wait_for("^Paste$", 15, tap=True)
        wait_for("^Save and listen$", 10)
    phone(className="android.widget.EditText").click()
    time.sleep(2)
    phone(className="android.widget.EditText").set_text(book)
    time.sleep(2)
    if i == 0:
        picture("7b-paste-with-keyboard")
    wait_for("^Save and listen$", 10, tap=True)
    if i == 2:
        tidy()
    stop = film("play-in-background") if i == 2 else None
    wait_playing(60)
    time.sleep(9 if i == 2 else 3)
    if stop:
        controls()
        picture("store-2-reading")
        shell("input keyevent HOME")
        time.sleep(8)
        shell("cmd statusbar expand-notifications")
        time.sleep(4)
        if not playing():
            fail("it stopped in the background")
        shell("cmd statusbar collapse")
        shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
        time.sleep(3)
        stop()
    controls()
    if playing():
        wait_for("^Pause$", 5, tap=True)
        time.sleep(1)
    controls()
tidy()  # Android drops the tidy status bar along the way
stop = film("tour")
wait_for("^Library$", 20, tap=True)
time.sleep(2)
picture("store-1-library")
wait_for("^Voices$", 20, tap=True)
time.sleep(2)
picture("store-3-voices")
wait_for("^Settings$", 20, tap=True)
time.sleep(2)
picture("store-5-settings")
phone.swipe(540, 1500, 540, 700, steps=40)
time.sleep(2)
stop()
wait_for("^Listen$", 20, tap=True)
time.sleep(2)
controls()


def make_audiobook():
    for _ in range(3):  # all the way up, or the button sits under the clock
        phone.swipe(540, 600, 540, 1400)
    wait_for("^Audiobook$", 15, tap=True)
    wait_for("^Make the audiobook$", 15, tap=True)
    for _ in range(5):  # Android asks once whether Cobra may show its progress
        if any(words == "Allow" for words, _, _ in screen()):
            wait_for("^Allow$", 5, tap=True)
            break
        time.sleep(1)


make_audiobook()
wait_for("^Your audiobook is ready", 240)
time.sleep(1)
picture("store-4-audiobook")
wait_for("^Close$", 10, tap=True)
# a longer text, so that the film shows the audiobook still being made outside Cobra
wait_for("^Library$", 20, tap=True)
time.sleep(2)
wait_for("^Paste$", 15, tap=True)
wait_for("^Save and listen$", 10)
phone(className="android.widget.EditText").click()
time.sleep(2)
phone(className="android.widget.EditText").set_text("Three classics\n\n" + "\n\n".join(BOOKS * 5))
time.sleep(3)
wait_for("^Save and listen$", 10, tap=True)
wait_playing(60)
controls()
if playing():
    wait_for("^Pause$", 5, tap=True)
    time.sleep(1)
controls()
tidy()
stop = film("audiobook-in-background")
make_audiobook()
time.sleep(4)
if any(words.startswith("Your audiobook is ready") for words, _, _ in screen()):
    fail("the text is too short to film an audiobook being made in the background")
shell("input keyevent HOME")
time.sleep(4)
shell("cmd statusbar expand-notifications")
time.sleep(5)
picture("8b-audiobook-in-background")
if not any("Making an audiobook" in words for words, _, _ in screen()):
    fail("the progress of the audiobook is not in the notifications")
work = shell(f"dumpsys activity services {APP} | grep -iE 'isForeground|ServiceRecord'")
print("background work:", work[:1500])
if not re.search(r"ExportService[^\n]*\n[^\n]*isForeground=true", work):
    print(shell("logcat -d -s Cobra ActivityManager")[-3000:])
    fail("Android may stop the audiobook while other apps are open")
shell("cmd statusbar collapse")
time.sleep(1)
shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
time.sleep(5)
stop()
wait_for("^Your audiobook is ready", 400)
picture("8-audiobook-ready")
wait_for("^Save or share$", 10, tap=True)
time.sleep(4)
picture("9-share")
if "chooser" not in shell("dumpsys activity activities | grep -iE 'topResumed|ResumedActivity'").lower():
    fail("no share sheet opened for the audiobook")
shell("input keyevent BACK")
time.sleep(1)
alive()
print("APP OK")
