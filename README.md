<div align="center">

![拾光下载](docs/banner.svg)

**一次粘贴，批量收藏。让素材整理少一点重复操作。**

Windows 本地工具 · 抖音视频与图集 · 互动数据 · Excel 导出

[![Release](https://img.shields.io/github/v/release/hua-ting/shiguang-download?color=ef5b85&label=最新版本)](https://github.com/hua-ting/shiguang-download/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-587767)](#下载与开始使用)
[![License](https://img.shields.io/badge/Code-MIT-65548b)](LICENSE)

[**下载 Windows 版**](https://github.com/hua-ting/shiguang-download/releases/latest) · [功能介绍](#可以做什么) · [开发与构建](#开发与构建) · [反馈问题](https://github.com/hua-ting/shiguang-download/issues/new/choose)

</div>

## 为什么做这个工具

最初只是想解决一个小麻烦：有一批抖音链接需要保存，每条都复制、识别、点击下载，很费时间。后来逐步加上图集分类、命名规则、视频尺寸调整和数据导出，也把界面做成了可自定义的粉色主题。

现在把它开源。**完整功能免费使用，包括外观自定义和 Excel 导出，没有付费解锁。** 欢迎下载、修改，也欢迎带着具体问题一起完善。

## 界面预览

![拾光下载主界面](docs/app-preview.png)

<details>
<summary>查看漫画版（相同布局与功能）</summary>

![拾光下载漫画版](docs/app-preview-comic.png)

</details>

*截图使用演示记录，不代表真实作品或实时互动数据。*

## 可以做什么

| 场景 | 功能 |
| --- | --- |
| 一次处理很多链接 | 粘贴多条链接、完整分享文案或导入 TXT；自动去重，支持长链接、短链接与图集链接 |
| 少等一步 | 自动下载开关；开启后识别完成即下载，关闭后可以勾选所需作品 |
| 整理素材 | 视频与图片分开存放；自选下载目录；按序号、作者、标题、作品 ID、日期、分辨率命名 |
| 适配上传尺寸 | 自定义宽高；补边、裁剪、拉伸三种模式；尺寸已符合时直接保存，避免重复转码 |
| 整理作品数据 | 点赞、收藏、评论、分享等可用数据；排序、搜索、筛选、刷新；按当前列表或勾选项导出 Excel |
| 管理历史 | 默认最新添加优先；批量删除记录；全选或部分保留；重设起始序号与连续编号 |
| 释放空间 | 清理临时缓存；将当前列表下载文件移入 Windows 回收站 |
| 换个喜欢的外观 | 自定义主题色、字体风格、本机背景图；可恢复默认主题 |

本工具优先保存网页可提供的播放版本，通常不带平台额外叠加的水印；**不会擦除作者已经嵌入画面的文字或标识**。网页返回的资源决定最终可用画质，不能恢复不存在的高清细节。

## 下载与开始使用

1. 打开 [最新版本 Releases](https://github.com/hua-ting/shiguang-download/releases/latest)。
2. 在 **Assets** 任选一种风格：`shiguang-download-v2.10.0-simple-windows-x64.exe`（简约奶油粉）或 `shiguang-download-v2.10.0-comic-windows-x64.exe`（漫画描边）。也提供对应 ZIP 分享包，包含 EXE、说明与许可证。**两版功能、布局与组件完全相同，Excel 导出均免费。**
3. Windows 10 / 11 64 位电脑双击 EXE 即可。已内置 Node.js 和视频处理组件，**无需安装 Python、Node.js 或命令行工具**；电脑需安装 Microsoft Edge 或 Google Chrome。
4. 浏览器会打开本机页面。粘贴链接，设置自动下载开关，再点击「添加作品」。需要时在「保存设置」中选择目录和输出尺寸。
5. 下载结束后点击「打开文件夹」。右上角「更多」包含浏览器验证、任务记录导出与退出；也可从系统托盘退出。

GitHub 自动生成的 `Source code` 是源码，不是可直接运行的安装包。当前提供的是**免安装 EXE**，首次运行会将组件解压到本机用户目录；尚未进行代码签名，Windows 可能显示未知发布者。只从本仓库 Release 下载并核对随附 SHA-256。

### 数据放在哪里

- 默认下载目录：用户的 `Downloads/抖音批量下载`，也可在界面中修改。
- 视频、图集和 Excel 分别归类保存；报表在所选目录的「数据报表」子目录。
- 简约版的设置、记录、浏览器会话和运行组件：`%LOCALAPPDATA%\ShiguangBatch-custom`，兼容此前版本升级；漫画版为 `%LOCALAPPDATA%\ShiguangBatch-comic`。
- 两种风格可同时运行，**记录与外观设置各自保存，不自动同步**；默认下载位置相同，也可各自修改。无需删除旧版记录。
- 删除任务记录**不会**删除视频；清除缓存**不会**删除作品、记录或登录会话；移动到回收站后需自行清空回收站才会释放磁盘空间。
- 源码运行时，默认在项目的 `data/`、`downloads/` 存放数据，这些目录均被 Git 忽略。

### 常见问题

<details>
<summary><b>打不开或仍然打开旧版本？</b></summary>

先暂停旧版队列并等当前任务结束，然后从托盘退出旧版，再启动新 EXE。启动器会检查运行版本与主题；旧版仍在工作或验证时不会强行关闭。浏览器标签页或悬停左上角标题可核对版本号，系统托盘可区分简约版与漫画版。若仍失败，查看数据目录的 `desktop.log` / `launcher.log`，提交前遮盖本机路径和个人信息。
</details>

<details>
<summary><b>链接识别失败、需要登录或验证？</b></summary>

点击右上角「更多 → 浏览器验证」，在打开的浏览器中自行完成平台要求，再返回重试。私密、已删除、地区限制及当前账号无权访问的作品不保证可用。平台页面与风控会变化，工具不承诺每条链接都能解析，也不提供验证码绕过。
</details>

<details>
<summary><b>自定义尺寸为什么比较慢？</b></summary>

尺寸不同时需要重新编码，耗时受视频长度、分辨率和电脑性能影响；尺寸符合时会读取实际文件尺寸后直接复制，保留原编码。关闭自定义尺寸可直接保存原视频。尺寸一致的视频仍可能是 H.265；本选项不承诺统一转换编码。
</details>

<details>
<summary><b>数据缺失或和抖音显示不一样？</b></summary>

互动数据是采集时的快照，接口未提供的字段不等于零；页面展示可能存在取整或刷新延迟。可选择作品后刷新并重新导出。报表用于素材整理，不作为平台官方数据证明。
</details>

## 开发与构建

目标平台为 Windows x64。使用 Node.js 22+、npm 和已安装的 Edge / Chrome。正式包使用 Node.js 24.14.0、Playwright 1.62.1、FFmpeg 6.1.1。

```powershell
git clone https://github.com/hua-ting/shiguang-download.git
cd shiguang-download
npm ci
# 需要视频尺寸转换或打包时，准备固定版本 FFmpeg（会校验 SHA-256）
powershell -NoProfile -ExecutionPolicy Bypass -File packaging/setup-runtime.ps1
npm start
```

在浏览器打开终端显示的本机地址，默认 `http://127.0.0.1:17863`。无需下载 Playwright 自带 Chromium，工具使用本机 Edge / Chrome。

```powershell
npm test       # 离线逻辑回归测试
npm run test:ui # Edge 无头测试：界面、筛选、尺寸设置、外观、选择性 Excel 导出
npm run build  # Windows .NET Framework C# 编译器，输出两种风格的 EXE 和 ZIP
# 单独构建漫画版：
powershell -NoProfile -ExecutionPolicy Bypass -File packaging/build.ps1 -Style comic
# 源码预览漫画版（默认 simple）：
$env:DOUYIN_UI_STYLE = 'comic'
npm start
```

构建脚本只打包明确列出的应用文件，不会带入 `data/`、下载文件或浏览器登录记录。若更换 Node.js 构建版本，请同步更新 `packaging/NODE-LICENSE.txt`。当前版本未配置云端 CI，以上检查在本机执行。

| 文件 | 职责 |
| --- | --- |
| `server.cjs` | 本机 HTTP 服务、任务队列、设置与数据接口 |
| `engine.cjs` / `lib.cjs` | 浏览器解析、资源选择与下载 |
| `video-output.cjs` | 实际尺寸检测、跳过不必要转换、FFmpeg 处理 |
| `statistics.cjs` / `xlsx-export.cjs` | 数据整理与 Excel 导出 |
| `storage.cjs` / `windows.cjs` | 缓存、文件夹和回收站操作 |
| `public/` | 无前端框架依赖的本地界面 |
| `packaging/` | C# 启动器、Windows 构建与运行组件准备 |

环境变量：`DOUYIN_BATCH_PORT` 更改源码服务端口；`DOUYIN_BATCH_DATA` 指定源码数据目录；`DOUYIN_UI_STYLE` 选择 `simple` / `comic`；`DOUYIN_DESKTOP_HOME` 覆盖 EXE 用户目录（测试隔离或迁移时使用，两种风格应指定不同目录）。不要将服务转发到公网。

## 隐私与使用范围

程序仅监听本机回环地址，不提供上传到作者服务器的功能，也没有内置广告或分析追踪。解析与下载会直接访问抖音及其媒体域名；平台浏览器会话留在本机。背景图片也只保存在本机。

本项目为独立工具，与抖音官方无隶属关系。请仅处理自己拥有权利或获得授权的内容，并遵守平台规则与适用法律；开源许可证不授予第三方作品的版权。

## 参与与许可

欢迎 [报告问题](https://github.com/hua-ting/shiguang-download/issues/new/choose)、提出改进或提交 PR。先阅读 [贡献指南](CONTRIBUTING.md)；安全问题请参阅 [SECURITY.md](SECURITY.md)。发布变化见 [CHANGELOG](CHANGELOG.md)。

项目代码采用 [MIT License](LICENSE)。随包的 Node.js、Playwright、FFmpeg 等遵循各自许可证，特别是 FFmpeg 为独立调用的 GPL v3 组件，**不属于 MIT 授权范围**。详见 [第三方声明](THIRD_PARTY_NOTICES.md)。

