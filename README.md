# GZH · 个人工具箱

[![release](https://img.shields.io/github/v/release/dike1999/gzh-personal-toolbox)](https://github.com/dike1999/gzh-personal-toolbox/releases)
[![license](https://img.shields.io/github/license/dike1999/gzh-personal-toolbox)](LICENSE)

基于 Electron 的个人桌面工具箱：左侧工具轨切换不同小工具，右侧是当前工具的工作区。每个工具独立演进，持续扩展。

当前首个模块为「文书重命名」：递归扫描文件夹中的 PDF / Word，按可配置规则识别文档类型、提取字段并自动重命名，可检查二维码并导出 Excel 报告。虚拟打印工具继续保留：批量处理 PDF、水印清理与逐文件检测报告。

![界面截图](docs/screenshot.png)

## 工具箱

顶栏左侧是工具轨，点击切换小工具；尚未开放的模块也会明确标注「待开放」。

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 文书重命名 | 可用 | 文档类型识别、字段提取与标准命名（PDF / Word） |
| SP 存档 | 可用 | 汇总 Excel 驱动的本地存档与浏览器自动化上传 |
| 邮件草稿 | 可用 | 本地业务表匹配、联系人填充与 Outlook 草稿生成 |
| 应用配置 | 可用 | 运行时导入并保存敏感配置，不写入源码 |
| 虚拟打印工具 | 可用 | 批量 PDF 虚拟打印 / 水印清理 |
| 密文 | 可用 | 检验报告标准要求整列与检验结果数字遮盖，支持扫描页 OCR |
| 自动识别并重命名 | 部分可用 | 规则重命名可用，智能识别尚未接入 |
| 自动打水印 | 已接入 | 预览并批量添加 PDF 水印 |
| 文件比对 | 可用 | 两份 PDF 逐字段核对、字符级差异定位与本地 OCR，支持多组合记录、最佳版本与 Excel 导出 |

## 虚拟打印工具

### 功能

- 自动移除 `/Subtype /Watermark` 注释水印
- 自动关闭名称命中 `watermark / 水印 / logo / confidential` 的 OCG 图层
- 未检测到水印也会输出副本，不会中断流程
- 输入支持单个文件、多选文件，或递归包含子文件夹的整个目录
- 保存方式二选一：覆盖原文件，或添加可编辑后缀另存新文件（可指定统一输出目录）
- 文件列表点击即切换左侧预览；分栏宽度可拖拽调整
- 处理记录保留在通知历史中，可按时间回看每一次运行
- 保存后输出「检测报告」，逐项列出：
  - 注释型水印：数量、页码、是否全部移除
  - 图层型水印：图层名、是否写入 `OFF`
  - 输出残留校验：重新解析产物，确认没有残留
  - 文字 / 图片浮层水印：当前版本未实现检测，明确标记而非静默通过
  - 页数校验：输出与源文件一致
- 先写临时文件再 rename；失败不产生半成品
- 加密 PDF 直接拒绝并说明原因；带数字签名的 PDF 检测后给出警告，仍可继续处理 / 打印，输出会移除 `SigFlags` / 签名字段并把签名 Widget 降级为普通图章，电子章外观保留、原签名失效

### 能力边界

- 当前只处理**注释型**与**图层型**水印；文字 / 图片浮层水印需要后续接入文本层检测与人工确认。
- 图层水印采用「关闭图层」而非删除内容，保证不误删正文。
- 电子章 / 数字签名导致 Acrobat 报错的结构分析与虚拟打印对比见 [docs/signature-vs-print.md](docs/signature-vs-print.md)。

## 界面与设置

- 主题：深色（Console graphite）/ 暖色（暖纸色板），跟随应用持久化
- 左右分栏宽度可拖拽、双击复位，宽度持久化
- 左下角「设置」为统一入口，后续语言、默认目录等选项会继续加入

## 下载

最新版本：[Releases](https://github.com/dike1999/gzh-personal-toolbox/releases)

| 平台 | 产物 |
| --- | --- |
| Windows x64 | `GZH 个人工具箱-<version>-win-x64-Setup.exe`（安装版） |
| Windows x64 | `GZH 个人工具箱-<version>-win-x64.zip`（免安装） |

安装包未签名：Windows 会触发 SmartScreen，选择「更多信息 → 仍要运行」。

## 本地开发

环境要求：Node.js 22+、npm（本项目强制 npm，禁止 yarn / pnpm）。

模块目录、状态、样式与 IPC 约定见 [工具箱-模块开发规范.md](docs/工具箱-模块开发规范.md)。

按工具查找页面、IPC 和主进程实现，见[项目架构](docs/项目架构.md)。AI 协作从 [AGENTS.md](AGENTS.md) 开始，按[验证指南](docs/AI项目配置.md)选择检查项。脚本可读取[项目索引](ai-project.json)。

```bash
git clone https://github.com/dike1999/gzh-personal-toolbox.git
cd gzh-personal-toolbox
npm install
npm run dev
```

`npm run dev` 会同时启动 Vite（默认 `http://localhost:5173`）和 Electron 窗口，渲染进程支持 HMR。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动开发调试（Vite + Electron） |
| `npm run lint` | ESLint 检查 |
| `npx tsc --noEmit` | TypeScript 类型检查 |
| `node scripts/verify-processor.mjs` | 处理器回归：注释 / OCG / 普通 PDF（需要 Node 24 直接运行 TS） |
| `npm run build:app` | 构建 `dist/` 与 `dist-electron/`，不打包安装包 |
| `npm run dist:win` | 打包 Windows NSIS + zip（x64） |

## 更换应用图标

把新的方形原图放到任意位置后执行（需要 macOS 的 `swift` / `sips` / `iconutil`）：

```bash
scripts/build-icons.sh /path/to/icon.png
```

脚本会：

1. 自动裁掉外围留白、投影和「AI生成」等水印区域
2. 套用 Apple 图标网格：1024 画布、824 内容、100px 四周留白、22.5% 圆角
3. 生成 `build/icon.png`、`build/icon.icns`、`build/icon.ico`

`electron-builder.json5` 与开发态 Dock 图标会自动使用这些文件。

打包产物目录为 `release/<package.json 的 version>/`。

## 发布流程

推送到 `v*` 标签会触发 [.github/workflows/release.yml](.github/workflows/release.yml)：

1. `windows-latest` 构建 Windows x64 的 NSIS 与 zip
2. 自动创建 GitHub Release 并上传上述产物

```bash
npm version 1.0.2 --no-git-tag-version
git add package.json package-lock.json
git commit -m "chore: release 1.0.2"
git push
git tag v1.0.2
git push origin v1.0.2
```

## 目录结构

```
electron/
  main.ts                 窗口、单实例、IPC、pdfview:// 协议
  preload.ts              contextBridge 白名单 API
  docRename/              文书重命名：文件夹扫描、重命名、Excel 报告、二维码页面抓取
  localTools/              SP 存档 + 邮件草稿：Excel、Playwright Chrome、Outlook COM
  pdf/processor.ts         虚拟打印：水印检测、签名清理、签章拍平
  pdf/watermark.ts         自动打水印：可编辑标注 / 固化图片、页码范围
src/
  App.tsx                 工具箱外壳、工具顺序、主题、页面装配
  components/             工具轨、通用图标等外壳组件
  pages/
    docRename/            文书重命名：类型识别、字段提取、命名规则、二维码检查
      components/         工具栏、结果表、处理日志
      lib/                PDF/Word 解析、文本规则、日期、二维码、命名配置
    spArchive/            SP 存档：汇总预览、归档结果、上传状态
    emailDraft/           邮件草稿：文件匹配、联系人匹配、Outlook 草稿
    virtualPrint/         虚拟打印：页面、预览、台账、历史通知
      components/         RunReport / HistoryPanel / NotificationBar
    autoRename/           规则重命名
      components/         模板栏、规则编辑、预览表、智能识别占位
    autoWatermark/        自动打水印
      components/         单页 PDF 预览、参数表单、参数滑杆
    fileCompare/          文件比对
      components/         文件选择、双页对照、差异清单
      lib/                PDF 元素提取、字段对齐、字符级 diff
  lib/ocr.ts              共享本地 OCR（RapidOCR worker）
  App.css / tokens.css    全局设计 token、外壳与通用状态
  shared/                 工具注册表与进程间类型
scripts/
  build-icons.sh          从源图生成 png/icns/ico
  make-icon.swift         Apple 图标网格裁剪与圆角处理
```

## 依赖

`React` + `react-dom` + `pdf-lib` + `pdfjs-dist`。虚拟打印预览使用 Chromium 查看器，自动打水印的单页预览使用 PDF.js 渲染。

## 包管理约定

- 强制 npm：`preinstall` 会校验包管理器，yarn / pnpm 安装会失败。
- npm 源固定为淘宝镜像（`https://registry.npmmirror.com`），见 `.npmrc`；海外环境可直接改回官方源。
- Electron / electron-builder 二进制同样走镜像；npm 11 会打印 `Unknown project config "electron_mirror"` 警告，属预期。
- 不提交 `yarn.lock` / `pnpm-lock.yaml`，统一提交 `package-lock.json`。

## 免责声明

本工具只应用于**自己拥有或已获得授权**的 PDF。请遵守文件来源方的使用条款与当地法律，不要用它绕过版权保护或付费内容限制。

## License

[MIT](LICENSE)
