# 项目开发规则

## 文档位置

- 项目文档统一存放在 `docs/`。
- 开发日志统一存放在 `docs/开发日志/`。
- 实施计划统一存放在 `docs/实施计划/`。
- 新增文档时，优先放入上述目录，不要在项目根目录散落文档。

## 本机环境与工具链

- 当前开发环境是 Windows 上的 WorkBuddy + WSL2 Ubuntu 工作区；仓库位于 WSL 文件系统，Bash 默认工作目录即规范工作区路径：
  `//wsl.localhost/Ubuntu/home/abeltomato/workspace/projects/AbelTomato.github.io`
- WorkBuddy 沙箱的写权限只认上述 UNC 规范路径。命令中不要 `cd W:/...`，也不要用 `W:/...` 盘符传路径，否则写操作会被沙箱拒绝（EACCES）：`git fetch` / `git push` 写对象和 pack 会报 `Permission denied`，脚本 `mkdir`、写文件也会失败。统一使用默认 cwd 或 UNC 路径。
- `wsl.exe` 被命令安全规则拦截，无法把命令转交给 WSL 内的 Linux 工具链；Bash 实际执行的是 Windows 侧 PortableGit bash 和 Windows Node。
- Windows 侧 `pnpm` 命令不可用（corepack shim 损坏，执行会挂起）。需要跑脚本时使用 `node_modules/.bin/*`（如 `astro`、`tsc`）或 `node`；依赖安装和构建优先在 WSL 终端中执行，避免 Windows 与 Linux 的 `node_modules` 原生二进制（esbuild、sharp 等）互相覆盖。
- 需要隔离验证时，可把源码复制到 C 盘临时目录重新 `pnpm install`（`pnpm-workspace.yaml` 需带 `allowBuilds: esbuild/msw/sharp: true`）。

## 开发日志

- 按日期归档，每天使用一个 `YYYY-MM-DD.md` 文件，存放在 `docs/开发日志/`，例如 `docs/开发日志/2026-12-27.md`。
- 同一天的记录追加到同一个文件，按时间顺序排列。
- 写入日志前先获取当前上海时间（Asia/Shanghai），并使用该时间确定日志文件日期和记录时间。
- 文件第一行使用以下格式：

  `#YYYY-MM-DD开发日志`

- 每条记录使用以下格式作为小节标题：

  `## ##hh:mm:ss-xxxxx`

  其中 `hh:mm:ss` 是 24 小时制，`xxxxx` 是简短的主题或记录标识。

- 日志内容尽可能简洁易懂，只保留模型恢复上下文所需的信息：目标、已完成的修改、验证结果、当前状态、阻塞项和下一步。
- 有实质进展、状态变化或验证结果时追加日志；不要重复粘贴完整代码或冗长过程。

## 实施计划

- 实施计划存放在 `docs/实施计划/`，文件名使用能说明任务的名称，建议格式为 `YYYY-MM-DD-<任务名称>-实施计划.md`，以 `.md` 结尾。
- 计划至少说明目标、背景、范围、实施步骤、涉及文件、验证方式、风险与回滚方式，以及完成标准。
- 执行过程中及时更新计划状态和步骤进度；重要进展同时记录到当天的开发日志。
- 新建计划时可参考 `docs/实施计划/TEMPLATE.md`。

## 工作约定

- 开始工作前先查看相关实施计划和最近的开发日志，恢复当前上下文。
- 结束工作前确认文档与代码状态一致，并补充必要的开发日志。
