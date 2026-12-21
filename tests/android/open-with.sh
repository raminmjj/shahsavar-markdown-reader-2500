#!/usr/bin/env bash
set -euo pipefail

sdk_tools="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-35;google_apis;x86_64"
build_tools="$ANDROID_HOME/build-tools/35.0.0"
android_jar="$ANDROID_HOME/platforms/android-35/android.jar"
fixture="$PWD/tests/android"
work=$(mktemp -d)
export ANDROID_AVD_HOME="$work/avd"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
mkdir "$ANDROID_AVD_HOME"
trap 'status=$?; if (( status != 0 )); then cat "$work/emulator.log" 2>/dev/null || true; adb shell cat /sdcard/open-with.xml || true; adb logcat -d -t 350 || true; fi; adb emu kill || true; exit "$status"' EXIT

"$sdk_tools/sdkmanager" "platform-tools" "emulator" "$image" "platforms;android-35" "build-tools;35.0.0"
sudo chmod a+rw /dev/kvm
"$sdk_tools/avdmanager" create avd --force --name shahsavar-test --package "$image" \
  --path "$ANDROID_AVD_HOME/shahsavar-test.avd" <<< no
test -f "$ANDROID_AVD_HOME/shahsavar-test.ini"
"$ANDROID_HOME/emulator/emulator" -avd shahsavar-test -no-window -no-audio -no-boot-anim \
  -no-snapshot -gpu swiftshader_indirect >"$work/emulator.log" 2>&1 &

mkdir "$work/classes" "$work/dex"
"$JAVA_HOME/bin/javac" --release 17 -classpath "$android_jar" -d "$work/classes" "$fixture/OpenWithFixture.java"
"$build_tools/d8" --min-api 23 --lib "$android_jar" --output "$work/dex" \
  "$work/classes/ir/markdownreader/fixture/"*.class
"$build_tools/aapt2" link -I "$android_jar" --manifest "$fixture/AndroidManifest.xml" \
  --min-sdk-version 23 --target-sdk-version 32 -o "$work/fixture-unsigned.apk"
zip -j "$work/fixture-unsigned.apk" "$work/dex/classes.dex"
"$build_tools/zipalign" -f 4 "$work/fixture-unsigned.apk" "$work/fixture-aligned.apk"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$work/fixture.jks" -storepass android \
  -keypass android -alias fixture -keyalg RSA -validity 30 -dname CN=Fixture
"$build_tools/apksigner" sign --ks "$work/fixture.jks" --ks-pass pass:android \
  --out "$work/fixture.apk" "$work/fixture-aligned.apk"

apk=$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' -print -quit)
reader=$("$build_tools/aapt2" dump packagename "$apk")
timeout 180 adb wait-for-device
for (( attempt=0; attempt<90; attempt++ )); do
  if [[ $(adb shell getprop sys.boot_completed | tr -d '\r') == 1 ]]; then break; fi
  sleep 2
done
[[ $(adb shell getprop sys.boot_completed | tr -d '\r') == 1 ]]
adb shell input keyevent 82
adb install "$apk"
adb install "$work/fixture.apk"

open_document() {
  adb shell am start -W -n ir.markdownreader.fixture/.OpenWithFixture \
    --es reader "$reader" --es document "$1"
}

wait_for_text() {
  for (( attempt=0; attempt<15; attempt++ )); do
    adb shell uiautomator dump /sdcard/open-with.xml >/dev/null 2>&1 || continue
    if adb shell cat /sdcard/open-with.xml | grep -F "$1" >/dev/null; then return; fi
    sleep 1
  done
  printf 'Missing Android UI text: %s\n' "$1" >&2
  return 1
}

adb shell am force-stop "$reader"
open_document 101
wait_for_text 'Cold Markdown document'
echo 'Cold launch opened Markdown from an opaque content URI.'

adb exec-out cat /sdcard/open-with.xml > "$work/toolbar-before.xml"
adb shell dumpsys window > "$work/windows.txt"
screen=$(adb shell wm size | tail -1 | tr -d '\r' | awk '{print $NF}')
width=$(cut -dx -f1 <<< "$screen")
height=$(cut -dx -f2 <<< "$screen")
adb shell input swipe "$((width / 2))" "$((height * 3 / 4))" "$((height / 3))" 450
wait_for_text 'Open file'
adb exec-out cat /sdcard/open-with.xml > "$work/toolbar-after.xml"
python3 - "$work" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

work = Path(sys.argv[1])
before, after = [ET.parse(work / f"toolbar-{state}.xml") for state in ("before", "after")]

def button_bounds(tree):
    return next(node.get("bounds") for node in tree.iter("node") if node.get("content-desc") == "Open file")

assert button_bounds(before) == button_bounds(after), "The toolbar moved during scroll"
assert not any("Cold Markdown document" in (node.get("text", "") + node.get("content-desc", ""))
               for node in after.iter("node")), "The swipe did not scroll past the document heading"
windows = (work / "windows.txt").read_text()
bottoms = re.findall(r"(?:mType|type)=statusBars[^\n]*?(?:mFrame|frame)=\[\d+,0\]\[\d+,(\d+)\]", windows)
assert bottoms, "Could not read the Android status bar bounds"
status_bottom = max(map(int, bottoms))
button_top = int(re.findall(r"\d+", button_bounds(after))[1])
assert 0 < status_bottom <= button_top, (status_bottom, button_top)
print(f"Toolbar stayed at {button_bounds(after)} after scroll, below status bar ending at {status_bottom}px.")
PY

pid=$(adb shell pidof "$reader")
open_document 102
wait_for_text 'Warm Markdown document'
[[ -n "$pid" && $(adb shell pidof "$reader") == "$pid" ]]
echo 'The running reader opened the second document in the same process.'

open_document 103
wait_for_text 'Choose a .md or .markdown file.'
wait_for_text 'Warm Markdown document'
echo 'A non-Markdown document was rejected and the previous document stayed open.'
