# 第三方来源与许可证（发布前审核）

- Capacitor core / cli / android 8.6.2：MIT，[官方仓库](https://github.com/ionic-team/capacitor)。
- Gradle Wrapper 8.14.3：[官方校验值](https://gradle.org/release-checksums/)；本机 wrapper JAR 的 SHA-256 已与官方一致。保留相关许可和声明。
- AndroidX、Android Gradle Plugin、Google Maven、Maven Central 等为 Android 构建依赖。分发 APK 前，应检查实际运行依赖的 LICENSE/NOTICE 并附必要声明。
- npm 传递依赖由 package-lock.json 固定，现有元数据涉及 MIT、ISC、Apache-2.0、0BSD、BlueOak-1.0.0、Unlicense 等。源码仓库不包含 node_modules。
- Web 棋盘为 Canvas 程序绘制，图标脚本使用 Pillow 生成，音效文件为原项目内现有非音乐程序合成。未发现 Web 引用外部脚本、远程 API 或外部素材链接。Pillow 仅用于生成图标，不是浏览器运行依赖。
- 围棋引擎采用简单劫、Benson 无条件活判定、Bouzy 影响力、启发式战术；算法名称不表示复制第三方实现。此前曾讨论 Kaya / Tenuki / Jev Go，现有源码未找到这些库名或明确引入证据。需项目所有者/原开发记录确认实际来源，不能仅凭静态扫描断定原创。

项目自有部分沿用 v1.5 项目 MIT 许可。KataGo 实验新增第三方：
- Web KaTrain（MIT）：https://github.com/Sir-Teo/web-katrain ，固定 commit c417f5bf357f410c07f13341cef1c85108de60b2；使用其本地 Worker 入口，无远程客户端模块进入 bundle。许可证、带版权声明的 esbuild legal 文件位于 app/katago。
- TensorFlow.js core / CPU / WASM / WebGPU 4.22.0 和 long 4.0.0（Apache-2.0）；pako 2.1.0（MIT AND Zlib）；seedrandom 3.0.5（MIT）。具体授权文本在 app/katago/licenses；完整依赖审查与实际 Android 分发声明仍需收尾。
- 本地模型 g170-b10c128-s1141046784-d204142634（11,138,361 字节），来源 https://katagoarchive.org/g170/neuralnets/g170e-b10c128-s1141046784-d204142634.bin.gz ，[官方网络授权](https://katagotraining.org/network_license/) 明确 g170 为 CC0；原档案授权文本已携带。模型 SHA-256：1a8e05a4ea3fca20dab79410cbb566c760767fcdd2fa0b701cfe259a84cc8b04。
