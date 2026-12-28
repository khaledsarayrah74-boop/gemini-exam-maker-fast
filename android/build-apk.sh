#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BT="${SDK}/build-tools/35.0.0"
PLATFORM="${SDK}/platforms/android-35/android.jar"

SRC_DIR="${ROOT}/app/src/main"
BUILD_DIR="${ROOT}/build"
GEN_DIR="${BUILD_DIR}/gen"
OBJ_DIR="${BUILD_DIR}/obj"
DEX_DIR="${BUILD_DIR}/dex"
OUT_APK="${ROOT}/GeminiExamMaker.apk"
KEYSTORE="${ROOT}/debug.keystore"

echo "=== Cleaning build directory ==="
rm -rf "${BUILD_DIR}"
mkdir -p "${GEN_DIR}" "${OBJ_DIR}" "${DEX_DIR}"

echo "=== 1. Compiling resources with aapt2 ==="
"${BT}/aapt2" compile --dir "${SRC_DIR}/res" -o "${BUILD_DIR}/res.zip"

echo "=== 2. Linking APK resources and generating R.java ==="
"${BT}/aapt2" link \
  -I "${PLATFORM}" \
  --manifest "${SRC_DIR}/AndroidManifest.xml" \
  -A "${SRC_DIR}/assets" \
  --java "${GEN_DIR}" \
  -o "${BUILD_DIR}/unaligned.apk" \
  "${BUILD_DIR}/res.zip"

echo "=== 3. Compiling Java sources ==="
find "${SRC_DIR}/java" "${GEN_DIR}" -name '*.java' > "${BUILD_DIR}/sources.txt"
javac --release 11 \
  -cp "${PLATFORM}" \
  -d "${OBJ_DIR}" \
  @"${BUILD_DIR}/sources.txt"

echo "=== 4. Converting bytecode to DEX with d8 ==="
"${BT}/d8" --lib "${PLATFORM}" --min-api 24 --output "${DEX_DIR}" $(find "${OBJ_DIR}" -name '*.class')

echo "=== 5. Packaging classes.dex into APK ==="
cp "${BUILD_DIR}/unaligned.apk" "${BUILD_DIR}/with_dex.apk"
(cd "${DEX_DIR}" && zip -qj "${BUILD_DIR}/with_dex.apk" classes.dex)

echo "=== 6. Aligning APK with zipalign ==="
"${BT}/zipalign" -f -p 4 "${BUILD_DIR}/with_dex.apk" "${BUILD_DIR}/aligned.apk"

echo "=== 7. Ensuring debug keystore exists ==="
if [ ! -f "${KEYSTORE}" ]; then
  keytool -genkeypair -v \
    -keystore "${KEYSTORE}" \
    -storepass android \
    -alias androiddebugkey \
    -keypass android \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Gemini Exam Maker,O=ExamMaker,C=JO" >/dev/null 2>&1
fi

echo "=== 8. Signing APK with apksigner ==="
"${BT}/apksigner" sign \
  --ks "${KEYSTORE}" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --out "${OUT_APK}" \
  "${BUILD_DIR}/aligned.apk"

echo "=== 9. Verifying signed APK ==="
"${BT}/apksigner" verify --verbose "${OUT_APK}" | head -n 12
ls -lh "${OUT_APK}"
echo "=== DONE: ${OUT_APK} ==="
