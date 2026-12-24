# Android 构建
项目使用 Capacitor 8.6.2（见 package-lock.json），Node.js 22+、JDK 21、Android SDK Platform 36 和对应构建工具。请从官方渠道安装：[Capacitor 环境](https://capacitorjs.com/docs/getting-started/environment-setup)、[Android Studio](https://developer.android.com/studio)、[Gradle](https://gradle.org/releases/)。

建议放在不含特殊字符的路径中。项目不需要固定盘符、特定用户目录或镜像源。安装后确保 JAVA_HOME、ANDROID_HOME / SDK 路径指向本机实际位置。
    
在源码根目录：

    npm ci
    npx cap sync android

然后进入 android：
    
Windows:

    .\gradlew.bat assembleDebug

Linux/macOS:

    ./gradlew assembleDebug

调试产物位于 android/app/build/outputs/apk/debug/。若失败，检查 SDK、JDK 和 Capacitor 同步结果。

正式版请使用自己保管的发布签名，绝不提交私钥或密码。本项目保留原应用的发布签名逻辑，但候选不含签名材料。未配置正式签名时 assembleRelease 生成未签名 APK；应使用自己的发布密钥签名，不得将未签名或 debug APK 当成正式签名包。正式发布前应验证签名、版本、源码资产一致性并提供 SHA-256。不能用不同密钥覆盖原有正式安装。

本次 v1.6 发布验收的构建环境离线缺少 Lint 专用依赖，故未执行 Android Lint；使用正式 release 变体编译打包后独立签名核验。正常开发环境请运行完整 Lint。
