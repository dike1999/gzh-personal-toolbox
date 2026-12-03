# Electron PDF 去水印工具 · 分阶段实施方案

目标：单文件 + 批量目录去「浮层水印」，输出质量不降级，误删可控。

前提判断（先说结论）：**这不是一个"识别一下就能自动删"的问题**。四类水印中只有两类能全自动，另两类必须有人工确认环节。方案里所有设计都围绕这个约束展开，跳过这一步的产品形态会翻车。

---

## 一、进程架构与技术选型

```
┌──────────────── 渲染进程 (Renderer) ─────────────────┐
│  React UI                                              │
│  pdf.js 预览 / 可疑对象标注 / 勾选确认                  │
└──────────────────────────┬────────────────────────────┘
                           │ preload + contextBridge
                           │ ipcRenderer.invoke（单一入口，白名单方法）
┌──────────────────────────▼────────────────────────────┐
│  主进程 (Main)                                        │
│  ├─ dialog / 文件系统 / 输出目录管理                   │
│  ├─ Probe：水印分类器（纯结构分析，无渲染）            │
│  ├─ Remover：按策略删除（pdf-lib / mupdf）             │
│  └─ 任务队列调度                                       │
└──────────────────────────┬────────────────────────────┘
                           │ utilityProcess / worker_threads
┌──────────────────────────▼────────────────────────────┐
│  处理进程池（2~4 个，可配）                            │
│  × 每个 PDF 独立处理，内存隔离，崩溃不影响主进程        │
└───────────────────────────────────────────────────────┘
```

关键决策：

| 项 | 选择 | 理由 |
| --- | --- | --- |
| 壳 | Electron + TypeScript | 你已定的方向 |
| 构建 | electron-vite | 主/预加载/渲染三端一体，HMR 好用 |
| UI | React + Tailwind | 组件化成本低，不引入重型设计系统 |
| 结构操作 | `pdf-lib` | 纯 JS 无原生依赖，删注释/改 OCG 够用，打包零负担 |
| 复杂操作 | `mupdf` (wasm) | 内容流手术只有它能做，API 与 PyMuPDF 同源 |
| 预览 | `pdfjs-dist` | 渲染 + `getTextContent` + `getOperatorList` 一套打通 |
| 批处理 | `utilityProcess` | Electron 官方给重任务用的，比 worker_threads 在打包后更稳 |
| 配置 | `electron-store` | 记住输出策略、并发数、上次目录 |
| 打包 | `electron-builder` | NSIS 安装包 + 免安装 zip 两种产物 |

**不要用 `print` / `printToPDF` 做去水印。** 上一轮已经验证：`printToPDF` 对 PDF 输入抓不到 PDFium 插件内容；`print()` 虽然能走系统虚拟打印机，但要用户手点对话框、且对内容流水印照样保留。这条路留给"用户坚持要手动打印"的场景，不进主流程。

---

## 二、水印分流策略（方案的核心）

分类器输出的不是"有/没有水印"，而是**"能不能安全地自动删"**：

| 类型 | 结构判据 | 自动删除 | 误伤风险 |
| --- | --- | --- | --- |
| `annotation` | `page.Annots` 中存在 `Subtype=Watermark` | ✅ 全自动 | 极低 |
| `ocg` | `OCProperties.OCGs` 名字命中 `watermark/水印/logo`，或内容流出现 `/OC /Watermark` BDC 标记 | ✅ 全自动（关层）或 ⚠️ 半自动（删层内容） | 低 |
| `content-text` | 满足任一：字号 > 1.8× 正文中位数；旋转角偏离 0 > 5°；同一文字在 ≥60% 页面出现在相同相对坐标；`ExtGState` 的 `ca/CA` < 0.5 | ⚠️ **必须人工确认** | **高**，与正文重叠时会一起删 |
| `content-image` | 同一 Image XObject 在 ≥60% 页面被 `Do` 引用，且尺寸接近整页 | ⚠️ 必须人工确认 | 中 |
| `scanned` | 整页只有一张大图（无文字层） | ❌ 不支持 | — |

`scanned` 类型要**明确拒绝并在 UI 里说明**：那类水印是像素，只能图像修补（inpaint），超出本工具范围，硬做会把文件搞坏。

为什么 `content-text` 必须人工确认：我本地实测过，用 bbox 框选擦除半透明大字水印时，PyMuPDF 的 `apply_redactions()` 会把重叠的正文一起抹掉（样本里正文只剩一个 `R`）。真实文件里水印和正文重叠是常态，所以"检测出来就直接删"这个交互一定会出事。UI 里必须有"高亮 + 勾选 + 执行"这一步。

---

## 三、Phase 0：先把水印分类器写出来

**目标：不写任何删除逻辑，先弄清你手上的文件是什么货色。**

这是整个项目最高性价比的一步。如果统计出来 80% 是 `annotation` / `ocg`，后面根本不用碰 mupdf；如果大半是 `content-text`，那你需要提前接受"人工确认"的产品形态，UI 设计完全不同。

### 交付物

`scripts/probe.ts`，不依赖 Electron，纯 Node 可跑：

```bash
npx tsx scripts/probe.ts ./samples --json report.json
```

输出每份文件的：页数、水印类型、置信度、嫌疑对象数、涉及页码。

### 实现要点

```ts
// 1) 注释型：pdf-lib 直接读，不需要渲染
const doc = await PDFDocument.load(bytes, { updateMetadata: false })
for (const page of doc.getPages()) {
  const annots = page.node.Annots()
  if (annots?.size()) {
    annots.asArray().forEach(ref => {
      const d = doc.context.lookup(ref, PDFDict)
      const sub = d?.get(PDFName.of('Subtype'))?.toString()
      if (sub === '/Watermark') hits.push({ page: idx, kind: 'annotation' })
    })
  }
}

// 2) OCG 型：读 catalog 的 OCProperties
const ocp = doc.catalog.lookup(PDFName.of('OCProperties'), PDFDict)
const ocgs = ocp?.lookup(PDFName.of('OCGs'), PDFArray)
// 逐个看 name，命中 /watermark|水印|logo|confidential/i 就标记

// 3) 内容型：切到 pdfjs-dist 拿文字层与透明度
const pdf = await getDocument({ data: bytes, useSystemFonts: true }).promise
const page = await pdf.getPage(1)
const tc = await page.getTextContent()
const items = tc.items.map(i => ({
  str: i.str,
  size: Math.hypot(i.transform[2], i.transform[3]),
  angle: Math.atan2(i.transform[1], i.transform[0]) * 180 / Math.PI,
  x: i.transform[4], y: i.transform[5],
  w: i.width, h: i.height
}))
// 正文中位数：样本 > 200 字符的命中才参与统计，避免短文件失真
// 透明度：getOperatorList() 里追 setGState({ca, CA})，与当前 text 对象按顺序对齐
```

跨页重复检测很有效，值得单独实现：把每页 span 归一化成 `(文字, round(x/页宽, 2), round(y/页高, 2))`，统计出现页数占比 ≥ 0.6 的项，基本就是水印。这条规则对平铺水印也成立。

### 验收标准

- `npx tsx scripts/probe.ts ./samples` 不报错跑完 30 份真实 PDF
- 每份都有类型判定，`unknown` 占比 < 15%
- 人工抽检 10 份，判定正确率 ≥ 80%（拿渲染图肉眼对）
- 输出一份分布统计：`annotation 6 / ocg 9 / content-text 12 / scanned 2 / unknown 1`

### 风险与对策

| 风险 | 对策 |
| --- | --- |
| pdfjs 在 Node 里 worker 加载失败 | 用 `pdfjs-dist/legacy/build/pdf.mjs`，不启 worker |
| 加密 PDF 直接抛异常 | `catch` 后标 `encrypted`，不计入分母；UI 里提示需 qpdf 解密 |
| 中文字体导致 span 合并混乱 | 以 `fontSize` + 行块为主，不依赖单字符 |

**Phase 0 结束前不要开始写 UI。** 分类器的准确率决定整个产品可不可做。

---

## 四、Phase 1：单文件最小 demo

**目标：一条命令跑通"读入 → 去水印 → 输出"，不碰界面。**

### 交付物

```bash
npx tsx scripts/clean.ts in.pdf out.pdf --strategy auto
```

- `auto`：只处理 `annotation` / `ocg`，遇到 `content-text` 直接报 `needs-review` 并退出码 2
- 失败不写输出文件，不产生半成品

### 实现顺序（严格按此顺序，每步可回滚）

1. 读入 + 原样输出（验证 pdf-lib 读写不失真：页数、文字数、文件能被 Chrome 打开）
2. `annotation` 删除：过滤 `Annots` 里的 `/Watermark` 引用
3. `ocg` 关闭：把目标 OCG 的 xref 写进 `OCProperties.D.OFF`
4. `ocg` 彻底删内容：删 `BDC/EMC` 标记块（这一步用 mupdf，pdf-lib 做不到）
5. 输出后自动 verify

### 第 1 步的代码骨架

```ts
const src = await fs.readFile(inputPath)
const doc = await PDFDocument.load(src, { updateMetadata: false })
await fs.writeFile(outputPath, await doc.save({ useObjectStreams: false }))
// 注意：useObjectStreams: false 输出更易用 qpdf 排查，体积略大
```

### 验收标准

- 四类样本（annot / ocg-on / ocg-off / content-text）各跑一遍，结果符合预期
- `annotation` / `ocg` 两类输出后，页数不变、正文文字数不变（±1 个空白字符容差）
- 用 Chrome 和 Acrobat 各打开一次，无报错、无空白页
- `content-text` 样本正确返回 `needs-review`，而不是默默输出坏文件

### 关键坑

- `doc.save()` 默认会重建 xref 表，某些带数字签名的 PDF 会因此失效。有签名的文件要单独识别并拒绝（读 `catalog.AcroForm` 与 `SigFlags`）。
- 输出目录不要跟输入同路径，`fs.writeFile` 写同名文件时如果中途抛错会得到 0 字节文件。先写 `.tmp` 再 `rename`。

---

## 五、Phase 2：单文件完整 UI

**目标：把 demo 变成一个你能交给同事用的窗口。**

### 布局

```
┌───────────────┬───────────────────────────────┬────────────────┐
│ 文件队列      │  pdf.js 预览                  │ 检测结果       │
│ · 缩略图      │  缩放 / 翻页 / 旋转           │ · 类型标签     │
│ · 类型标记    │  嫌疑对象高亮框                │ · 嫌疑列表     │
│ · 状态点      │  点击框选中/取消             │ · 勾选 / 排除  │
└───────────────┴───────────────────────────────┴────────────────┘
│ 输出策略 ▾   输出目录 ▾          [开始处理]   进度 ──●──  │
└────────────────────────────────────────────────────────────┘
```

单文件模式下就是一个文件占满三栏；批量模式下左侧是列表，右侧跟随选中项。**两种模式共用同一套组件**，只是数据源不同——别写两套 UI，后面维护会崩。

### 状态机（每个文件一个实例）

```ts
type FileState =
  | { s: 'idle' }
  | { s: 'probing' }
  | { s: 'needs-review'; hits: Hit[] }   // content-text / content-image
  | { s: 'ready'; hits: Hit[] }          // annotation / ocg，可一键
  | { s: 'cleaning' }
  | { s: 'verifying' }
  | { s: 'done'; outputPath: string; diff: VerifyReport }
  | { s: 'failed'; reason: string }
  | { s: 'unsupported'; reason: 'scanned' | 'encrypted' | 'signed' }
```

`unsupported` 单独一个状态，不要和 `failed` 混。用户看到「这份文件不支持」和「处理出错了」时的反应完全不同。

### 交互流

1. **拖入或选择** → 自动 `probing`（防抖 300ms，避免批量拖入时刷屏）
2. `ready` 状态：右侧显示「检测到 3 处注释水印」+ 直接可点的「去除」
3. `needs-review` 状态：预览图叠加半透明红框，右侧列表可勾选；默认全不勾，用户必须主动选
4. **执行** → `cleaning` → `verifying` → `done`
5. `done` 时提供**前后对比**：按住空格键临时显示原图（或左右分屏滑杆），这是用户判断有没有误删的唯一手段，必须做
6. `failed` 显示具体原因 + 「重试」按钮，不要只弹一个 toast

### 预览层的两个细节

- pdf.js 在 Electron 里必须显式设 `GlobalWorkerOptions.workerSrc`，否则白屏。用 `import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'`
- 高亮框坐标要从 PDF 用户空间（pt，左下原点）转换到 canvas 像素（左上原点），`scale` 计算错一位就会框偏。写完先用一个已知位置的样本验证

### 验收标准

- 拖入单个 PDF → 3 秒内出类型和预览
- `annotation` / `ocg` 文件：点一次按钮就完成，无需看预览
- `content-text` 文件：不勾选任何项时「执行」按钮是 disabled
- 输出后能一键「打开所在文件夹」
- 窗口 900×640 和 1600×1000 下都不出现横向滚动条
- 关窗重开后，上次的输出目录和策略还在

---

## 六、Phase 3：批量目录处理

**目标：100 份文件丢进去，能稳定跑完并告诉哪些没处理。**

### 数据流

```
选目录 → 递归扫描(*.pdf，可配 maxDepth) → 去重(按 realpath)
   → 队列[ probe → 分组 ]
   → 自动组：直接进处理池
   → 需确认组：不处理，汇总到「待人工处理」清单
   → 不支持组：汇总到「不支持」清单
   → 汇总报告
```

`需确认组` 绝对不能在批量里静默删。这是产品底线：批量场景用户不会逐份看，默认动作只能是最保守的。

### 并发与内存

- 处理池默认 **2 个** `utilityProcess`，可在设置里调到 1~4
- 每个子进程只处理一份文件，完成后退出（不复用），避免 pdf-lib 内存不释放
- 单文件超过 200MB 直接跳过并标记 `too-large`，不尝试
- 主进程只做调度和聚合，不持有文件 Buffer

### 输出策略（三选一，存配置）

| 策略 | 行为 | 备注 |
| --- | --- | --- |
| `subdir`（默认） | `<原目录>/_clean/<原名>.pdf` | 最安全，原件不动 |
| `suffix` | 同目录 `<原名>.clean.pdf` | 方便，但会污染原目录 |
| `overwrite` | 覆盖原件 | 必须二次弹窗确认，且先备份到 `_backup/` |

### 失败与中断

- 单份失败：记录原因，**继续跑**，不中断整批
- 全部跑完后弹报告：成功 N / 跳过 M / 失败 K，失败项可「仅重试这些」
- 进度落盘：`.progress.json` 记录已完成文件 hash，程序崩溃重启后提示「继续上次任务」
- 用户点「停止」：不再派发新任务，已启动的允许完成，不产生半成品

### 验收标准

- 100 份混合样本跑完无崩溃，峰值内存 < 1.2GB
- 中途 kill 进程，重启后能继续而不是从头
- 输出目录结构与策略一致，同名冲突自动加 `_1` 后缀而不是覆盖
- 结束后报告里每一项都能点开定位到源文件
- 批量过程中拖入新文件，不会打破当前进度条（或明确提示「下次生效」）

---

## 七、Phase 4：打包与打磨

- `electron-builder` 出两个产物：NSIS 安装包（同事装）、免安装 zip（内网传更快）
- 图标、应用名、文件关联（双击 .pdf 能开，可选）
- 设置持久化：输出策略、并发数、上次目录、是否保留 `.progress.json`
- 日志：把每份文件的检测结果和删除动作写到 `%APPDATA%/<app>/logs/`，用户反馈问题时直接给日志
- 拖拽到窗口图标的系统行为、任务栏进度、单实例锁（避免同时开两个互相覆盖输出）

### 验收

- 在**一台没装过 Node 的干净 Windows** 上安装并跑通单文件和批量
- 安装包体积合理（Electron 基底 + mupdf wasm 大约 120~180MB）
- 卸载后无残留目录

---

## 八、目录结构建议

```
src/
  main/
    index.ts                # 窗口、单实例、生命周期
    ipc/pdf.ts             # 所有 ipcMain.handle，只做参数校验与转发
    pdf/probe.ts          # 分类器（纯结构分析，无 Electron 依赖）
    pdf/remove/annot.ts   # 删 Watermark 注释
    pdf/remove/ocg.ts     # 关层 / 删层内容
    pdf/remove/content.ts # mupdf 内容流手术
    pdf/verify.ts         # 输出后回归检查
    queue/scheduler.ts    # 批量调度、并发、进度落盘
    queue/worker.ts       # utilityProcess 入口
  preload/index.ts         # contextBridge 白名单
  renderer/
    App.tsx
    components/QueueList.tsx
    components/PdfPreview.tsx
    components/HitPanel.tsx
    components/RunBar.tsx
    state/fileMachine.ts   # 上面那个状态机
  scripts/
    probe.ts               # Phase 0 统计脚本（不依赖 Electron）
    clean.ts               # Phase 1 CLI demo
```

`probe.ts` 和 `clean.ts` 写成不 import 任何 `electron` 模块的纯 Node 文件。好处：以后想接 CI、想在服务端跑批，直接复用。

---

## 九、回归验证（每阶段都要跑）

去水印最怕的不是“没去掉”，是“去掉了但把正文也弄坏了”。所以固定四条回归：

1. **页数不变** = `PDFDocument.getPageCount()`
2. **正文文字不变**：`pdf.js getTextContent()` 提取全文，去掉嫌疑 span 后与原件对比，差异字符数 = 0
3. **渲染像素差在预期区域内**：前后各渲染 150dpi，逐页算 diff，差异像素只应落在水印 bbox 内
4. **第三方能打开**：至少 Chrome + 一个非 Chromium 阅读器（Acrobat / WPS / SumatraPDF 任选）

第 3 条是最硬的证据，也是唯一能证明“没误删”的手段。实现上不需要引入图像库，pdf.js 渲染到 canvas 后直接比 `getImageData()`。

---

## 十、里程碑与依赖顺序

```
M0  分类器跑出真实分布          ← 必须先做，否则后面都是猜
 │
 ├─ 分布以 annotation/ocg 为主 → 路线 A：pdf-lib 就够，直接进 M2
 │
 └─ content-text 占比高        → 路线 B：先验证 mupdf wasm 在 Electron 里能跑
      │
      M1  CLI demo（四类样本全过）
      │
      M2  单文件 UI（含 review 环节）
      │
      M3  批量（调度 + 断点续跑）
      │
      M4  打包交付
```

M0 的结论会改变 M1 的实现体量，所以不要跳。M1 的验收是“四类样本行为正确”，不是“代码能跑”。

---

## 十一、风险清单

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| 水印与正文重叠 | 误删正文 | 强制人工确认 + 像素 diff 闸门 |
| 扫描件水印 | 无法处理 | UI 明确拒绝，不提供半成品 |
| 加密 / 签名 PDF | 输出损坏 | 识别后直接 `unsupported`，不改文件 |
| mupdf wasm 体积与加载 | 启动变慢 | 懒加载，只在需要 content 手术时 import |
| pdf-lib 全内存 | 大文件 OOM | 200MB 阀值跳过 + 子进程隔离 |
| 字体嵌入导致文字层错位 | 提取对比失真 | 回归用渲染 diff 为主，文字对比为辅 |
| 第三方法律风险 | — | 仅处理自有/已授权文件，UI 首次启动加一句声明 |

---

## 十二、先做哪三件事

如果你现在就要动工，按这个顺序，能最快拿到第一个确定结果：

1. `npm create @quick-start/electron` 起项目，装 `pdf-lib`、`pdfjs-dist`
2. 写 `scripts/probe.ts`，拿你手上 10~30 份旧 PDF 跑一遍，把类型分布打印出来
3. 拿一份 `annotation` 或 `ocg` 的样本，用 `scripts/clean.ts` 跑通“读入→删除→写出”，用 Chrome 打开确认

第 2 步的结果直接决定后面是实现体的体量：只做 pdf-lib 集成，还是要上 hits 识别 + 人工确认 + mupdf。

