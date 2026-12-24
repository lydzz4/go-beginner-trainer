# 第三方来源与许可证

- Capacitor core / cli / android 8.6.2：MIT，[官方仓库](https://github.com/ionic-team/capacitor)。
- Gradle Wrapper 8.14.3：[官方校验值](https://gradle.org/release-checksums/)；本机 wrapper JAR 的 SHA-256 已与官方一致。保留相关许可和声明。
- AndroidX、Android Gradle Plugin、Google Maven、Maven Central 等为 Android 构建依赖。分发 APK 前，应检查实际运行依赖的 LICENSE/NOTICE 并附必要声明。
- npm 传递依赖由 package-lock.json 固定，现有元数据涉及 MIT、ISC、Apache-2.0、0BSD、BlueOak-1.0.0、Unlicense 等。源码仓库不包含 node_modules。
- Web 棋盘为 Canvas 程序绘制，图标脚本使用 Pillow 生成，音效文件为原项目内现有非音乐程序合成。未发现 Web 引用外部脚本、远程 API 或外部素材链接。Pillow 仅用于生成图标，不是浏览器运行依赖。
- 围棋引擎采用简单劫、Benson 无条件活判定、Bouzy 影响力、启发式战术；算法名称不表示复制第三方实现。此前曾讨论 Kaya / Tenuki / Jev Go，现有源码未找到这些库名或明确引入证据。需项目所有者/原开发记录确认实际来源，不能仅凭静态扫描断定原创。

项目自有代码使用 [MIT License](LICENSE)，仅适用于项目有权许可的部分。Capacitor（包括模板派生部分）遵守 [原 MIT 声明](licenses/Capacitor-MIT.txt)，Gradle Wrapper JAR 与启动脚本遵守 [Apache-2.0](licenses/Gradle-Apache-2.0.txt)；现有版权声明保留。发布 APK 前仍需核对实际随包分发的其他依赖及版权声明。
