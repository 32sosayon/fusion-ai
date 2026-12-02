#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$(cd ../.. && pwd)/estudio32-build-cache/sdk}}"
BT="$SDK/build-tools/${BUILD_TOOLS_VERSION:-35.0.1}"
JAR="$SDK/platforms/${ANDROID_PLATFORM:-android-35}/android.jar"
OUT="$PWD/build"
DIST="$PWD/dist"
KEY_DIR="${CLIPSTUDIO_KEYS:-$PWD/.local-sign}"
for f in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$JAR"; do
  test -r "$f" || { printf 'No se encuentra %s\n' "$f" >&2; exit 1; }
done
mkdir -p -- "$OUT/classes" "$OUT/dex" "$DIST"
find "$OUT/classes" -name '*.class' -delete
find "$OUT/dex" -name '*.dex' -delete
mapfile -t java_sources < <(find src/main/java -name '*.java' -print | sort)
if command -v javac >/dev/null; then
  javac --release 8 -encoding UTF-8 -cp "$JAR" -d "$OUT/classes" "${java_sources[@]}"
else
  ECJ="${ECJ_JAR:-$PWD/build-tools/ecj-3.39.0.jar}"
  test -r "$ECJ" || { echo 'Instala Java JDK o indica ECJ_JAR.' >&2; exit 1; }
  java -jar "$ECJ" -1.8 -encoding UTF-8 -bootclasspath "$JAR:$BT/core-lambda-stubs.jar" -classpath "$JAR:$BT/core-lambda-stubs.jar" -nowarn -d "$OUT/classes" "${java_sources[@]}"
fi
rm -f -- "$OUT/classes.jar" "$OUT/res.zip" "$OUT/unsigned.apk" "$OUT/aligned.apk"
(cd "$OUT/classes" && zip -q -r ../classes.jar .)
"$BT/d8" --min-api 28 --lib "$JAR" --output "$OUT/dex" "$OUT/classes.jar"
"$BT/aapt2" compile --dir src/main/res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/unsigned.apk" --manifest src/main/AndroidManifest.xml -I "$JAR" "$OUT/res.zip"
(cd "$OUT/dex" && zip -q "$OUT/unsigned.apk" classes.dex)
"$BT/zipalign" -f -v 4 "$OUT/unsigned.apk" "$OUT/aligned.apk" >/dev/null
(umask 077
 mkdir -p -- "$KEY_DIR"
 if ! test -s "$KEY_DIR/key.p12"; then
   python3 -c 'import secrets; print(secrets.token_urlsafe(24))' > "$KEY_DIR/password"
   keytool -genkeypair -storetype PKCS12 -keystore "$KEY_DIR/key.p12" -storepass:file "$KEY_DIR/password" -keypass:file "$KEY_DIR/password" \
      -alias clipstudio32 -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Clip Studio 32 Preview' 1>&2
 fi)
"$BT/apksigner" sign --ks "$KEY_DIR/key.p12" --ks-key-alias clipstudio32 \
  --ks-pass "file:$KEY_DIR/password" \
  --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out "$DIST/ClipStudio32-Android-v1.0.0.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs --verbose "$DIST/ClipStudio32-Android-v1.0.0.apk"
"$BT/zipalign" -c 4 "$DIST/ClipStudio32-Android-v1.0.0.apk"
"$BT/aapt2" dump badging "$DIST/ClipStudio32-Android-v1.0.0.apk" | grep -E '^(package:|minSdkVersion:|targetSdkVersion:|application-label:|launchable-activity:)'
sha256sum "$DIST/ClipStudio32-Android-v1.0.0.apk"
