# Android 构建

使用 Capacitor 8.6.2（锁定于 package-lock.json）、Node.js 22+、JDK 21、Android SDK 36。建议从官方渠道安装，且将源码放到不含非 ASCII 字符的可写路径中（Android Gradle 插件对 Windows 路径有限制）。

在项目根目录执行：

    npm ci
    npx cap sync android

进入 android 目录。Windows 执行：

    .\gradlew.bat assembleDebug

Linux/macOS 执行：

    ./gradlew assembleDebug

调试 APK 位于 android/app/build/outputs/apk/debug/。项目已保留原版 versionCode 6、versionName 1.5。公开候选没有复制原签名私钥或密码，生成的调试 APK 不是原正式 APK；此整理版尚未重新构建 Android。

构建正式 APK 应使用自己的正式签名并核查依赖的许可证、NOTICE、签名及源代码一致性。切勿提交 keystore、密码、local.properties 或构建产物。未配置正式签名时，原工程的 release 配置会回退为 debug 签名，不能当作正式发布。