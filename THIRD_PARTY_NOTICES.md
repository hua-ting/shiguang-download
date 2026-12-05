# 第三方组件与素材

本仓库的 MIT 授权适用于项目原创代码与文档，不替代第三方组件及素材各自的权利声明。

| 组件 | 发布包版本 | 许可证 / 来源 |
| --- | --- | --- |
| Node.js | 24.14.0 | MIT 与其所含第三方声明，完整文本见 `packaging/NODE-LICENSE.txt`；https://nodejs.org/dist/v24.14.0/ |
| Playwright / playwright-core | 1.62.1 | Apache-2.0；https://github.com/microsoft/playwright/tree/v1.62.1；安装后见对应 `LICENSE`、`NOTICE`、`ThirdPartyNotices.txt` |
| FFmpeg | 6.1.1 essentials，Gyan Windows x64 build | GPL v3；完整许可见 `runtime/FFMPEG-LICENSE.txt`，构建配置和依赖版本见 `runtime/FFMPEG-README.txt` |

FFmpeg 作为独立进程使用，未修改其二进制。原始发行包：
https://github.com/GyanD/codexffmpeg/releases/tag/6.1.1

FFmpeg 对应上游源码：
- https://github.com/FFmpeg/FFmpeg/commit/e38092ef93
- https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz
- https://ffmpeg.org/legal.html

本项目 Release 同时提供 FFmpeg 6.1.1 上游源码归档。该归档是 **FFmpeg 项目本身的源码**，不包含 Gyan 静态构建所用的全部外部库；外部库及版本由原始构建 README 列出，其许可证继续适用。重新分发或修改该运行组件时，应一并核对上游构建和各外部库的源码及许可要求，不要将本项目 MIT 许可证覆盖到这些组件。

前端的 `public/bow-background.jpg`、`public/kitty-mascot.jpg` 来自项目原有的用户提供设计素材，保留原样；其版权不因代码开源而转移，不对这些素材单独作 MIT 再授权。若二次发布或商业定制，可替换为自己拥有授权的图片。`docs/banner.svg` 与个人主页横幅为本次项目制作的矢量图。

