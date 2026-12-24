# AI 协作与验证

## 从任务定位文件

[AGENTS.md](../AGENTS.md) 维护仓库约定。Claude Code 通过 [CLAUDE.md](../CLAUDE.md) 导入它，GitHub Copilot 的[仓库指令](../.github/copilot-instructions.md)也指向它。安全规则由本地 `SECURITY.md` 和 `.security/` 提供，不随 Git 分发。

[ai-project.json](../ai-project.json) 是本仓库自定义的只读索引，供代理按需读取。它不会自动执行命令或限制文件访问。可在根目录查询某个工具，例如查看密文处理的渲染目录、桥接对象和 IPC 注册文件。

```sh
node -p "require('./ai-project.json').tools['ciphertext']"
```

先从 [项目架构](项目架构.md) 查入口，再读相关 hook、处理器和调用方。添加工具或改入口时，对照 `src/shared/tools.ts`、`electron/preload.ts` 和主进程注册点更新索引。命令以 `package.json` 和实际脚本为准。

## 按影响选择验证

| 变更范围 | 验证方法 |
| --- | --- |
| 仅文档和 AI 配置 | 运行 `git diff --check` 和 `git status --short`，单独检查未跟踪的新文件、相对链接和索引路径 |
| 应用源码 | `npx tsc --noEmit`、`npm run lint`、`npm run build:app`，再检查受影响的流程 |
| 页面与样式 | 在浅色、深色主题下检查布局、空状态、运行中和错误状态 |
| IPC 与批处理 | 核对类型、桥接、注册和调用方，覆盖取消选择、无效输入、单项失败及进度监听清理 |
| 虚拟打印处理器 | 用 Node 24 执行 `node scripts/verify-processor.mjs`，人工核对注释、图层、普通 PDF 和签名标记的输出，脚本只打印结果 |
| 密文与 OCR | 分别用文字页、扫描页和未命中页核对预览、最终遮盖范围及页数 |
| 归档、草稿、配置 | 使用脱敏表格和临时目录，隔离上传和 Outlook 操作。检查日志与导出内容，说明未经验证的平台或外部步骤 |

`npm run dev` 和 `npm run build:app` 都会通过 `scripts/copy-ocr-assets.mjs` 写入 `public/ocr/`、`public/tesseract/` 与 `src/assets/ort/`。只读分析或仅改文档时无需运行。交付时说明实际改动、已执行的检查和未验证项。
