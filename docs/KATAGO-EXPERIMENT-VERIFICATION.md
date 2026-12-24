# KataGo 实验第三档：构建及验收
- 官方源归档固定 c417f5bf357f410c07f13341cef1c85108de60b2；云端和 Windows 下载包 SHA-256 均为 9d8f8c3ed2b549f3fbf7094348fc9e0adda265eecb5a23eaff265f97907e5eba。npm ci 使用原锁、--ignore-scripts、官方 registry.npmjs.org，无运行预构建下载脚本。esbuild 0.27.2 只构建 src/engine/katago/worker.ts，输出浏览器 ESM bundle，固定三个版本/base define；1051 input，未包含 remoteClient / remoteProtocol / embeddedEngine 运行模块。模型官方哈希已反复核对。
- 模型与第三方许可见 THIRD_PARTY.md 和 app/katago/licenses，原 Web KaTrain 引擎不是自研。g170 中型网络并不代表柯洁或 AlphaGo；称号仅趣味。
- 云端实际 Node worker_threads + TF.js WASM（无外网 API）：9/13/19 路各取 12 次搜索，1222/521/1016 ms（9含冷启动）。交换黑白各一局对抗已发布 v1.5 L3（9路，种子313，12 visits），102 / 94 手自然结束，KataGo 两胜，应用数子双方分别81:0、0:81（贴目前）。样本仅两局，用现有启发式数子，不宣称段位。
- Windows 无界面 Edge、390×844、禁GPU实际 UI：9/13/19 路第三档真实落子，约 1978/1293/1609 ms（含界面等待），零页面错误、未发现外部网络请求；真实 KataGo 提示不改棋盘；落子后存档恢复；故意阻断模型文件触发明确降级；伪造延迟 Worker 响应不会污染新对局；file:// 仍能用两档原离线陪练，第三档禁用。
- 指定模型未联网调用 API，没有新增模型服务或端口暴露；测试服务器均仅 127.0.0.1 并关闭。早期 Android 独立试验包经过用户简单试玩；最终构建、签名和资源逐项核验见发布记录，最终包自动化真机及低端机性能尚未验证。
- 可复现浏览器构建：检出固定 commit、npm ci --ignore-scripts，使用本项目所附版本记录。执行 esbuild 的 bundle API：entryPoints 为 src/engine/katago/worker.ts，bundle=true, format=esm, platform=browser, minify=true, legalComments=linked, define: import.meta.env.BASE_URL="./", __APP_VERSION__="experimental", __APP_COMMIT__="c417f5bf357f"。复制 tfjs-backend-wasm/dist/*.wasm 到输出同级 tfjs，模型置 models/balanced.binpack。原项目的第三方授权与 legal comments 一并保留。
- 更新：12 项教学测试通过；9/13/19 路浏览器真引擎落子、提示不改棋盘、双击确认、最近一手/三手切换、读档/悔棋及模型失败降级通过，未观察到页面错误或外部网络请求。
