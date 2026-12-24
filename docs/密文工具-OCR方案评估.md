# 密文工具 · OCR 方案评估

> **2026-12-24 现状**：Electron 版「密文」已接入文字页与扫描页两种处理。OCR 实际使用本地 PP-OCRv4 ONNX（`@gutenye/ocr-browser` + `onnxruntime-web` 纯 WASM Worker，模型随包本地化），不是 Python RapidOCR 或原生系统 OCR；首次初始化在页面上覆盖全页「OCR 服务启动中」蒙层。命中遮盖的页面转为图片页输出。

> 记录于 2026-12-04。以下各节保留当时的方案评估与历史阶段，实际接口以 `src/shared/types.ts`、`electron/ciphertext/index.ts` 为准；剩余优化项见 [工具箱-后续优化清单.md](工具箱-后续优化清单.md)。

## 零、当前实施范围（2026-12-04 历史阶段）

先实现**检验报告遮盖**的纯文本版本：

- 只处理带文字层的电子 PDF
- 扫描页 / 无文字层 PDF 先返回「需要 OCR」提示，不阻断其它文件
- 扫描页 OCR 已接入（见顶部 2026-12-24 状态）

### 目标规则（来自 `tests/pdf_table_redactor.py`）

1. 跳过「检验报告首页」
2. 定位表头：
   - 标准要求 / 技术要求
   - 检验结果 / 检测结果
3. 遮盖「标准要求」整列正文，保留表头与表格线
4. 遮盖「检验结果」列中**包含数字**的单元格
5. 输出 `原名-遮盖版.pdf`（后缀可配置），原文件不动
6. 支持单个 / 多个文件、递归文件夹

### Electron 侧技术路线

- 已引入 `pdfjs-dist`（纯文本 PDF 的文本层与坐标提取）
- `getTextContent()` 返回的坐标直接是 PDF 用户空间（左下原点），可与 `pdf-lib` 矩形对齐
- `getOperatorList()` 的 `constructPath` 可提取表格横竖线：`minMax` 已转换到页面坐标
- 表格识别：
  - 竖向线条定位列边界
  - 横向线条定位表格底部
  - 无表格线时退回文字坐标推断，标记为低置信度
- 首页识别沿用 Python 版关键词规则

### 遮盖方式（待确认）

**方案 A：文本级删除（安全）**

- 将页面渲染为图片，在 Canvas 上画白色遮盖，再组装成新 PDF
- 优点：被遮内容真正不可复制、不可搜索
- 缺点：整页文字层丢失，输出变成扫描件；体积变大

**方案 B：视觉覆盖（保留文字层）**

- 用 `pdf-lib` 画白色矩形覆盖
- 优点：版面与未遮盖文字保持可复制
- 缺点：被遮文字仍存在于 PDF 内容流，可被复制 / 搜索，**不满足真正密文**

**建议**：默认方案 A（安全优先）；若后续需要「可复制全文」，再增加方案 B 并明确标记为「仅视觉遮盖」。

### 接口设计（当时草案；实际接口以 `src/shared/types.ts` 为准）

```
redact:inspect  读取 PDF，返回页级识别结果
  { pages: [{ page, isHomepage, standardColumn, resultColumn, textLayer }] }

redact:run      执行遮盖并输出副本
  options: {
    standardColumn: boolean   // 遮盖标准要求整列
    resultNumbers: boolean    // 遮盖检验结果数字
    mode: 'raster' | 'overlay'
  }
  result: {
    outputPath, pages, redactedPages,
    skippedScannedPages, warnings
  }

ocr:status      预留：检测本机 OCR 能力
ocr:run         预留：扫描页识别
```

### 页面结构

- 输入：单个 / 多个文件 / 文件夹（递归）
- 识别结果：逐页显示「首页跳过 / 标准要求列 / 检验结果列 / 无文字层」
- 选项：遮盖标准要求整列、遮盖检验结果数字
- 预览：原文件页 + 待遮盖区域高亮（已实现），并支持手动矩形/模板、页码与跳过页
- 输出：`原名-遮盖版.pdf`（后缀可配置）

## 一、目标

将 `tests/pdf_table_redactor.py` 的能力产品化，作为个人工具箱的「密文」小工具：

- 识别检测/检验报告中的 `标准要求 / 技术要求` 列与 `检验结果 / 结果` 列
- 遮盖「标准要求」整列正文，保留表头与表格竖线
- 「检验结果」列只遮盖包含数字的单元格
- 跳过报告首页
- 输出 `原名_遮盖版.pdf`，原文件不动
- 同时支持文字版 PDF 与扫描版 PDF

## 二、原型现状

`tests/pdf_table_redactor.py` 已实现上述规则，核心依赖：

- PyMuPDF：文字页定位表格线、加 redaction 注释并应用
- PaddleOCR 2.7.3 + paddlepaddle：扫描页表头识别
- OpenCV：扫描页竖线检测
- Pillow：扫描页白块遮盖
- tkinter：本地 GUI

局限：

- PaddleOCR 必须是 2.7.x + 本地模型，模型路径还含硬编码
- Python 运行时与 Electron 打包方式不兼容
- 扫描页整体重绘为图片，文字层会丢失

## 三、Electron 内置 OCR 选项

| 方案 | 安装包增量 | 单页耗时 | 中文准确率 | 成本与风险 |
| --- | --- | --- | --- | --- |
| PaddleOCR 2.7 + Python 运行时 | 数百 MB ～ 1GB | 依赖 Python | 高 | 不建议，打包与 CI 复杂度不可控 |
| RapidOCR / PaddleOCR-ONNX（onnxruntime-node） | 约 +60～120MB | 约 0.5～2 秒 | 高（与 PP-OCR 同源） | 离线可用、Apache 协议；需处理原生二进制架构与打包 |
| Tesseract.js（WASM） | 约 +20～50MB | 约 2～10 秒 | 中 | 集成最简单，中文与版面识别明显弱于 PP-OCR |
| 系统 OCR：macOS Vision / Windows OCR | 接近 0 | 很快 | 中上 | 零分发成本，但要维护两套原生桥接 |
| 云 OCR（百度/腾讯/阿里/火山等） | 接近 0 | 网络往返 | 高 | 按次计费、需要联网；简历/报告类文件涉及隐私，不宜默认上云 |

补充说明：

- 本地 OCR 不产生调用费用，主要成本是安装包体积、峰值内存（单页约 200～400MB）与 CPU。
- `onnxruntime-node` 需要按 macOS arm64/x64、Windows x64 分别构建，Electron CI 与签名流程要相应调整。
- 云 OCR 单价通常在「几分钱一次」量级，但具体以厂商当期计费为准。

## 四、推荐路线（2026-12-04 方案评估；实际落地为本地 PP-OCRv4 ONNX + WASM Worker）

### 第一阶段：优先做文字层

- 文字版 PDF 不需要 OCR，直接解析 PDF 文本与表格线
- 可复用当前 Electron 侧已有的 `pdf-lib` / PDF 结构处理经验
- 先完成「列识别 + 遮盖 + 报告」主链路，覆盖大多数电子报告

### 第二阶段：扫描页按平台接入

- macOS：Vision `VNRecognizeTextRequest`
- Windows：`Windows.Media.Ocr`
- 封装统一接口，识别失败时降级为「跳过并提示」

### 第三阶段：可选增强包

- 内置 RapidOCR ONNX 作为可选下载项，避免主安装包膨胀
- 或提供设置项：本地 OCR / 系统 OCR / 云 OCR

## 五、产品约束

- 遮盖必须在输出副本上完成，原文件始终不动
- 遮盖后需逐页记录：是否识别到列、遮盖数量、失败原因
- 首页识别、加密 PDF、扫描页识别失败都要有明确提示
- 支持批量文件夹与子目录，沿用虚拟打印工具的输入模型
- 不得默认上传文件到云端

## 六、待确认问题

- 扫描页是否会丢失文字层可接受？（当前原型会重绘为图片）
- 是否需要保留「检验结果」中的非数字文本？
- 遮盖颜色固定白色，还是允许配置？
- 是否需要导出遮盖前的识别坐标供人工复核？

