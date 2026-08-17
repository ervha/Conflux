# Project & Global Rules

## 1. Android Build & Install Rules
- **Mandatory `adb -r` Usage:** Android 実機またはエミュレーターへのインストール・更新時は、アプリデータを保持して上書きするために必ず `adb install -r <apk-path>`（`-r` フラグ付き）を使用すること。
- **ADB Absolute Path:** PATH に通っていない場合は `C:\Users\danun\AppData\Local\Android\Sdk\platform-tools\adb.exe install -r <apk-path>` を使用すること。

## 2. Git Commit Rules
- **Japanese Language:** コミットメッセージは英語ではなく必ず日本語で記述すること。
- **Version Prefix:** コミットメッセージの先頭に必ず `[vX.Y.Z]` を付与すること（例: `[v2.2.0] ...`）。
- **No Emojis:** コミットメッセージ、コード、コメントに絵文字を一切含めないこと。
