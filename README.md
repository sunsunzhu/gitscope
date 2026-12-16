# GitScope

一款基于 **Electron + React + TypeScript** 开发的现代桌面端 Git 图形化浏览与分支管理工具（灵感来自 `gitk`）。

## 核心特性

- **多目录多标签页 (Multi-Tab)**
  - 支持同时打开多个目录，每个目录独立占一个标签页，完整保留各自的选中分支、提交图滚动位置、Diff 查看状态与工作区草稿（秒切不重载）。
  - 标签页实时展示目录名、当前分支（或多仓库数量）与未提交变更提示点，自动记忆上次打开的标签页，并支持重复目录自动跳转。
  - 支持快捷操作：`+` 新建空白标签页、`Folder+` 直接在新标签页打开目录、中键关闭、右键菜单（关闭当前/关闭其他/资源管理器打开）以及键盘快捷键 `Ctrl+T` / `Ctrl+W` / `Ctrl+Tab` / `Ctrl+1~9`。
- **单仓库 / 多仓库目录自动识别**
  - 打开单个 Git 仓库目录：直接加载该仓库的全部分支、标签与提交历史。
  - 打开包含多个 Git 项目的父目录：自动递归扫描旗下所有 Git 仓库，在左侧切换仓库并查看未提交变更计数。
  - 自动记忆最近打开的目录。
- **分支与标签导航**
  - 列出所有本地分支（标注当前 HEAD、领先/落后远程提交数）、远程分支及 Tags。
  - 点击任意分支查看该分支的提交历史，或一键切换至「全部分支 (`--all`)」完整拓扑图模式。
  - 支持在侧边栏快速过滤分支/仓库。
- **SVG 提交拓扑图 (Commit Graph)**
  - 彩色轨道与平滑贝塞尔曲线呈现分支、合并与共同祖先结构。
  - 展示分支/远程/Tag/HEAD 徽章、提交说明、作者、相对/绝对时间与 Short Hash（点击复制）。
  - 支持键盘上下键浏览、分页加载更多记录，以及右键菜单（创建分支、分离检出、Cherry-pick、Reset `--soft`/`--mixed`、复制 Hash/信息）。
- **提交详情与语法高亮 Diff**
  - 展示完整提交元信息与可点击跳转的父提交链接。
  - 变更文件列表支持过滤与增删行统计，支持 **Unified** 与 **Split（并排对比）** 两种语法高亮 Diff 模式。
- **工作区管理 (Working Tree)**
  - 集中查看已暂存 (Staged)、未暂存 (Unstaged) 及未跟踪 (Untracked) 文件的实时 Diff。
  - 支持单文件/全部暂存、取消暂存、撤销更改 (Discard)、一键贮藏 (Stash) 以及直接编写提交说明进行 Commit。
- **Stash 贮藏管理**
  - 列出全部 Stash 记录，支持创建新贮藏（可选包含未跟踪文件 `-u`）、预览每个 Stash 包含的文件及 Unified/Split Diff，并支持 Apply、Pop、Drop 与清空全部。
- **Git Blame 代码追溯**
  - 支持在仓库任意分支/提交或工作区下浏览全部文件并查看逐行 Blame（含按提交新旧着色的热力条、同提交分组、悬浮高亮与点击 Commit Hash 直接跳转至拓扑图详情）。
  - 可直接从 Commit 变更文件或 Diff 顶部一键打开对应版本的 Blame。
- **深色 / 浅色主题切换**
  - 顶部工具栏一键切换 GitHub Dark / GitHub Light 双主题（含完整代码语法高亮与 Diff 配色），自动记忆偏好。
- **快捷分支与远程同步操作**
  - 支持分支 Checkout（含自动跟踪检出远程分支）、新建分支、删除分支（含强制删除选项）。
  - 支持 **Push / 首次发布分支**（自动识别未关联上游的本地分支并勾选 `git push -u`，可选目标远程、远程分支名及 `--force-with-lease`）、**Pull**（默认 Merge / `--rebase`）以及 `git fetch --all --prune`。

## 开发与启动

```bash
# 安装依赖
npm install

# 开发模式（热更新启动 Vite + Electron）
npm run dev

# 构建生产版本并启动 Electron 桌面窗口
npm start

# 仅构建
npm run build

# 打包为 Windows .exe（生成便携版 portable.exe 和安装包 Setup.exe 到 release/ 目录）
npm run dist

# 仅打包便携版单文件 .exe
npm run dist:portable

# 运行单元测试与 Git 集成测试
npm test
```

## 安全说明

GitScope 已禁用 `core.fsmonitor`、`protocol.ext`、`diff.external` 与 `textconv` 等高风险仓库配置项，并启用 Electron 沙箱与严格 CSP。但 Git 自身的 `clean`/`smudge` 过滤器驱动无法通过单一全局参数完全禁用，请勿在未审查 `.git/config` 与 `.gitattributes` 的情况下打开来历不明的仓库目录。
