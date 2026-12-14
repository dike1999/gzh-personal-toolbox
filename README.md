# 虚拟打印

[![release](https://img.shields.io/github/v/release/dike1999/gzh-personal-toolbox)](https://github.com/dike1999/gzh-personal-toolbox/releases)
[![license](https://img.shields.io/github/license/dike1999/gzh-personal-toolbox)](LICENSE)

基于 Electron 的桌面应用：批量处理 PDF，自动移除水印、清理签名结构、把签章拍平，并输出逐文件检测报告。

## 功能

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

## 能力边界

- 当前只处理**注释型**与**图层型**水印；文字 / 图片浮层水印需要后续接入文本层检测与人工确认。
- 图层水印采用「关闭图层」而非删除内容，保证不误删正文。
- 电子章 / 数字签名导致 Acrobat 报错的结构分析与虚拟打印对比见 [docs/signature-vs-print.md](docs/signature-vs-print.md)。

## 下载

最新版本：[Releases](https://github.com/dike1999/gzh-personal-toolbox/releases)

| 平台 | 产物 |
| --- | --- |
| Windows x64 | `虚拟打印-<version>-win-x64-Setup.exe`（安装版） |
| Windows x64 | `虚拟打印-<version>-win-x64.zip`（免安装） |
| macOS Apple Silicon | `虚拟打印-<version>-mac-arm64.dmg` |
| macOS Intel | `虚拟打印-<version>-mac-x64.dmg` |
| macOS | 对应 `.zip` 免安装版 |

安装包未签名：macOS 首次打开需右键「打开」，Windows 会触发 SmartScreen，选择「更多信息 → 仍要运行」。

## 本地开发

环境要求：Node.js 22+、npm（本项目强制 npm，禁止 yarn / pnpm）。

```bash
git clone https://github.com/dike1999/gzh-personal-toolbox.git
cd gzh-personal-toolbox
git checkout release/virtual-print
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
| `npm run dist:mac` | 打包 macOS dmg + zip（arm64、x64） |
| `npm run dist:win` | 打包 Windows NSIS + zip（x64） |
| `npm run dist:all` | 同时打包 macOS 与 Windows |

## 发布流程

推送到 `v*` 标签会触发 [.github/workflows/release.yml](.github/workflows/release.yml)：

1. `macos-15-intel` 构建 macOS arm64/x64 的 dmg 与 zip
2. `windows-latest` 构建 Windows x64 的 NSIS 与 zip
3. 自动创建 GitHub Release 并上传上述产物

```bash
npm version 1.0.1 --no-git-tag-version
git add package.json package-lock.json
git commit -m "chore: release 1.0.1"
git push
git tag v1.0.1
git push origin v1.0.1
```

## 目录结构

```
electron/
  main.ts                 窗口、单实例、IPC、pdfview:// 协议
  preload.ts              contextBridge 白名单 API
  pdf/processor.ts        水印检测、签名清理、签章拍平
  pdf/watermark.ts        水印标注实现（供历史水印清理复用）
src/
  App.tsx                 应用装配
  pages/virtualPrint/     虚拟打印：页面、预览、台账、历史通知
    components/           RunReport / HistoryPanel / NotificationBar
```

仓库主分支仍保留其他小工具的源码，本发布线只装配「虚拟打印」。
