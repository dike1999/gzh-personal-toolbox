# PDF Watermark Remover（单文件 Demo）

基于 [docs/electron-pdf-watermark-remover-plan.md](docs/electron-pdf-watermark-remover-plan.md)
的 Phase 1 / Phase 2 最小实现：Electron + React + Vite + pdf-lib。

## 当前能力

- 界面采用「打印」面板形态：左侧内嵌 Chromium PDF 查看器，右侧为目标打印机 / 页面 / 每版打印页数
- 选择单个 PDF、选择输出目录，点「保存」直接产出清理后的 PDF
- 勾选「使用系统对话框进行打印」时改为走系统打印对话框，用户选择「另存为 PDF」自行保存
- 自动移除 `/Subtype /Watermark` 注释水印
- 自动关闭名称命中 `watermark / 水印 / logo / confidential` 的 OCG 图层
- 未检测到水印也会输出原样副本，并在「检测报告」里逐项列出：注释水印、图层水印、输出残留校验、文字/图片浮层（暂未检测）、页数校验
- 文字 / 图片浮层水印标记为「未实现检测」，不会静默通过
- 输出 `原文件名_cleaned.pdf`，同名自动追加序号，不覆盖原文件
- 先写临时文件再 rename；输出后重新解析并校验页数一致
- 加密 PDF、带数字签名的 PDF 直接拒绝并给出原因
- 「使用预览程序打开 PDF」勾选后，保存成功会自动用系统预览程序打开产物

## 开发

```bash
npm install          # 本项目强制 npm，源固定淘宝镜像
npm run dev          # 开发模式
npm run lint         # ESLint
npm run build:app    # 类型检查 + 渲染端 / 主进程构建
node scripts/verify-processor.mjs   # 处理器回归：注释 / OCG / 普通 PDF
```

## 打包双端产物

```bash
npm run dist:mac     # dmg + zip，arm64 与 x64
npm run dist:win     # NSIS 安装包 + zip，x64
npm run dist:all     # 同时构建 mac 与 win
```

产物在 `release/<version>/`。

- 在 macOS 上构建 Windows 包需要安装 `wine`，或改在 Windows / CI 上执行。
- 当前未配置应用图标与代码签名，安装包会使用 Electron 默认图标并跳过签名。

## 发布云端安装包

仓库已配置 [.github/workflows/release.yml](.github/workflows/release.yml)：

- 推送 `v*` 标签时，GitHub Actions 会在 macOS 与 Windows runner 上分别构建
- 自动把 `.dmg` / `.zip` / `Setup.exe` 上传到对应的 GitHub Release

```bash
npm version 1.0.0 --no-git-tag-version   # 先把 package.json 版本号改成发布版本
git add package.json package-lock.json
git commit -m "chore: release 1.0.0"
git push
git tag v1.0.0
git push origin v1.0.0
```

然后在 GitHub 的 Actions 页面查看进度，完成后到 Releases 页下载产物。

未配置签名时：macOS 会提示「无法验证开发者」，Windows 会触发 SmartScreen 提示；正式分发建议接入 Apple Developer ID 与 Windows 代码签名证书。

## 为什么用 pdf-lib 而不是浏览器打印

- `printToPDF` 对 PDF 输入抓不到 PDFium 插件内容；`print()` 需要用户手点系统打印对话框，无法自动产出文件。
- 打印会重排 / 重嵌字体，丢失链接、书签、表单等结构，也无法精确控制删除范围。
- pdf-lib 做的是结构化编辑：只删目标注释、只关闭目标图层，不重新渲染内容，输出质量不降级。
- Chromium 的 PDF 查看器适合预览，不适合作为去水印手段。

## 目录

```
electron/main.ts           窗口、单实例、IPC、Chromium 预览窗口
electron/preload.ts        contextBridge 白名单 API
electron/pdf/processor.ts  探测、删除注释、关闭图层、原子写出与校验
src/App.tsx                单文件 UI
src/shared/types.ts        主进程与渲染端共享类型
scripts/verify-processor.mjs  无需 UI 的处理器回归脚本
```

## 包管理器约定

- 本项目强制使用 npm：`preinstall` 会校验包管理器，yarn / pnpm 安装会直接失败。
- npm 源固定为淘宝镜像（`https://registry.npmmirror.com`），配置见 `.npmrc`。
- Electron / electron-builder 二进制也走镜像下载；npm 11 会打印 `Unknown project config "electron_mirror"` 警告，属预期、可忽略。
- 请勿提交 `yarn.lock` / `pnpm-lock.yaml`，统一提交 `package-lock.json`。

如果你在海外或使用其它镜像，直接修改 `.npmrc` 中的 `registry` 即可，代码本身不依赖该源。

## 免责声明

本工具只应用于**自己拥有或已获得授权**的 PDF。请遵守文件来源方的使用条款与当地法律，不要用它绕过版权保护或付费内容限制。

## License

[MIT](LICENSE)
