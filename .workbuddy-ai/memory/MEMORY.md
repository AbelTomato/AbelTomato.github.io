# 项目长期约定

> 完整开发规则见根目录 `AGENTS.md`（文档位置、开发日志/实施计划格式、WSL 工作区路径约定）。

## 字号与响应式
- 字号滑块语义：UI 的 100% = 设计基准根字号 12.8px（`FONT_BASE_PERCENT = 80`，见 `src/features/floating-tools/fontSize.ts`），实际根字号 = 滑块值 × 80%。新增组件按 12.8px 根字号评估尺寸。
- 字号持久化 key 为 `fontScale`（旧的 `fontSize` 已废弃）；首屏由 `BaseLayout.astro` 内联脚本在绘制前应用，React 组件只负责同步。
- Tailwind 断点在 `src/styles/global.css` 的 `@theme` 中固定为 px（640/768/1024/1280/1536），不要改回 rem，否则字号滑块会带动断点漂移。
- 三栏布局侧栏轨道：`2xl:grid-cols-[clamp(19rem,15vw,24rem)_minmax(0,1fr)_clamp(19rem,15vw,24rem)]`。
- 浮动层 z-index：小乐魂 `z-[60]`、工具 dock `z-[70]`、工具弹窗（Portal）需 `z-[80]` 以上；小乐魂默认在左下角，右下角留给工具 dock 及其向左展开的面板。

## 本地环境注意
- **命令里不要用 `W:/` 盘符**。WorkBuddy 沙箱的写权限只认规范工作区路径（UNC：`//wsl.localhost/Ubuntu/home/abeltomato/workspace/projects/AbelTomato.github.io`，也就是 Bash 默认 cwd）；`cd W:/...` 或传 `W:/...` 路径的写操作会被沙箱拒绝（EACCES），表现为 `git fetch` 写对象/pack 报 `Permission denied`、脚本 `mkdir` 失败等。直接用默认 cwd 或 UNC 路径即可正常读写、fetch/push。
- `wsl.exe` 被命令安全规则拦截，agent 无法把命令转交给 WSL 内的 Linux 工具链；Bash 跑的是 Windows PortableGit bash + Windows node。
- Windows 侧 `pnpm` 命令本身不可用（corepack shim 路径错误，会挂起）；需要跑脚本时用 `node_modules/.bin/astro`、`node` 等，或把源码复制到 C 盘临时目录重新 `pnpm install` 验证（`pnpm-workspace.yaml` 需带 `allowBuilds: esbuild/msw/sharp: true`）。
