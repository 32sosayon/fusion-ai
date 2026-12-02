#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
d="$(mktemp -d)"
trap 'rm -rf -- "$d"' EXIT
if command -v javac >/dev/null; then
 javac --release 8 -encoding UTF-8 -d "$d" src/main/java/cl/sosayon/clipstudio/ClipLogic.java src/test/java/cl/sosayon/clipstudio/ClipLogicTest.java
else
 java -jar "${ECJ_JAR:-$PWD/build-tools/ecj-3.39.0.jar}" -1.8 -encoding UTF-8 -d "$d" src/main/java/cl/sosayon/clipstudio/ClipLogic.java src/test/java/cl/sosayon/clipstudio/ClipLogicTest.java
fi
java -cp "$d" cl.sosayon.clipstudio.ClipLogicTest
