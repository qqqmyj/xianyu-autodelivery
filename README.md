# 闲鱼自动发货 · 独立安卓版

基于开源项目 [Fangyuan-fyyyy/xiaohuangyu-assistant](https://github.com/Fangyuan-fyyyy/xiaohuangyu-assistant)（Apache-2.0）内核重新编译封装的**独立安卓 App**：不用 Termux、不用敲命令、不用改 hosts，装完打开就能用。

> 作者联系方式：闲鱼「爱哭小鬼」

## 目录结构

| 目录 | 说明 |
|---|---|
| `server/` | Go 后端内核 + React 管理后台（来自上游，含本地化与移动端适配改动） |
| `android/` | Android 原生外壳：常驻前台服务、开机自启、WebView 后台、桌面小组件、一键备份恢复、检测更新 |
| `docs/` | 独立版使用说明 |

## 主要功能

- 扫码绑定闲鱼账号，自动发货、自动确认发货、自动免拼
- 发货防坑自检、敏感词扫描、库存与卡密管理、交易自动化规则
- 前台常驻服务 + 常驻通知 + 15 秒心跳 + 断线重连 + 定时巡检 + 开机自启
- 自定义壁纸、跟随系统深浅色主题、一键备份/恢复配置
- 「更多设置与工具 → 检测更新」与「更新说明」页顶部按钮，对接本仓库 GitHub Releases 检查新版本并下载安装

## 自行构建

环境：Android SDK + NDK 27、Go 1.21+、Node.js 20+、JDK 17、Gradle 8.13。

```bash
# 1. 构建管理后台静态资源（直接输出到 server/internal/webui/static）
cd server/frontend && npm install && npm run build

# 2. 交叉编译 Go 内核为 Android arm64 动态库
cd server
CGO_ENABLED=1 GOOS=android GOARCH=arm64 \
  CC=<NDK>/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang \
  go build -ldflags "-s -w -X xianyu-go/internal/version.Version=<版本号> \
  -X xianyu-go/internal/version.Commit=android-arm64" \
  -o ../android/app/src/main/jniLibs/arm64-v8a/libxianyu.so ./cmd/server

# 3. 准备自己的签名文件（不要提交到 Git）
#    放到 android/keystore/xianyu-release.jks，并在 android/app/build.gradle 填写密码与别名

# 4. 打包 APK
cd ../android
gradle assembleRelease
```

当前检测更新仓库为 `qqqmyj/xianyu-autodelivery`（见 `UpdateChecker.DEFAULT_REPO`）。发布新版本时在该仓库创建 tag 形如 `v1.1.43` 的 Release，并上传带 `.apk` 后缀的 APK 附件，App 内点「检测更新」即可收到提示并直接下载安装。

## 开源许可

内核来自 [xiaohuangyu-assistant](https://github.com/Fangyuan-fyyyy/xiaohuangyu-assistant)，遵循 Apache-2.0，详见 `LICENSE`、`NOTICE` 与 `COMMERCIAL_LICENSE_NOTICE.md`。

## 风险提示

本工具用于卖家管理自己的店铺与订单，请遵守闲鱼平台规则；自动化操作存在账号风控风险，请自行评估。安装包仅从本项目 GitHub Releases 或作者本人渠道获取。
