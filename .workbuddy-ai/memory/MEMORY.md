# 项目长期约定

## 字号与响应式
- 字号滑块语义：UI 的 100% = 设计基准根字号 12.8px（`FONT_BASE_PERCENT = 80`，见 `src/features/floating-tools/fontSize.ts`），实际根字号 = 滑块值 × 80%。新增组件按 12.8px 根字号评估尺寸。
- 字号持久化 key 为 `fontScale`（旧的 `fontSize` 已废弃）；首屏由 `BaseLayout.astro` 内联脚本在绘制前应用，React 组件只负责同步。
- Tailwind 断点在 `src/styles/global.css` 的 `@theme` 中固定为 px（640/768/1024/1280/1536），不要改回 rem，否则字号滑块会带动断点漂移。
- 三栏布局侧栏轨道：`2xl:grid-cols-[clamp(19rem,15vw,24rem)_minmax(0,1fr)_clamp(19rem,15vw,24rem)]`。
- 浮动层 z-index：小乐魂 `z-[60]`、工具 dock `z-[70]`、工具弹窗（Portal）需 `z-[80]` 以上；小乐魂默认在左下角，右下角留给工具 dock 及其向左展开的面板。

## 本地环境注意
- 工作区在 WSL UNC 路径，Windows 侧 `node_modules` 不可用；需要本地验证时把源码复制到本机磁盘目录重新 `pnpm install`（`pnpm-workspace.yaml` 需带 `allowBuilds: esbuild/msw/sharp: true`）。
