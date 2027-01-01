#!/usr/bin/env bash
# 构建 Android Go 内核并做混淆加固（garble：标识符混淆 + 字符串字面量加密）。
# 所需环境：
#   - Go 1.26.x 工具链（需与 garble 版本匹配）
#   - garble（mvdan.cc/garble@v0.17.0）
#   - Android NDK 27+，通过 ANDROID_NDK_HOME 指定
# 用法：VERSION=1.5.9 ./scripts/build-android-hardened.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NDK="${ANDROID_NDK_HOME:?请设置 ANDROID_NDK_HOME（NDK 27+）}"
GARBLE="${GARBLE:-garble}"
OUT="${OUT:-$ROOT/android/app/src/main/jniLibs/arm64-v8a/libxianyu.so}"
VERSION="${VERSION:-dev}"

CC_BIN="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang"
[ -x "$CC_BIN" ] || { echo "找不到 NDK clang：$CC_BIN" >&2; exit 1; }

cd "$ROOT/server"
CGO_ENABLED=1 GOOS=android GOARCH=arm64 CC="$CC_BIN" \
  "$GARBLE" -literals -seed=random build -trimpath -buildvcs=false \
    -ldflags "-s -w -X xianyu-go/internal/version.Version=$VERSION -X xianyu-go/internal/version.Commit=android-arm64" \
    -o "$OUT" ./cmd/server
echo "已生成加固内核：$OUT"
