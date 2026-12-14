# 电子章 PDF：Adobe 报错与「浏览器虚拟打印」差异分析

## 背景

样本文件：

- `tests/虚拟打印前-原件.pdf`（406,063 字节）
- `tests/虚拟打印后-预期效果.pdf`（399,638 字节，Chrome 打印 → 另存为 PDF）

现象：

- 原件用 Adobe Acrobat 打开会报电子签名错误，无法正常编辑 / 重新签章。
- 用 Chrome 打开原件 → 打印 → 另存为 PDF 后，不再报错，可以编辑，也可以重新签章。
- 红色电子章在打印前后都可见；文档文字在打印前后都可编辑。

结论：Chrome 不是“修复”了签名，而是**把 PDF 重新渲染成一份全新的、无签名的 PDF**。Acrobat 不再有签名可验，所以不报错；印章外观被拍平成页面普通图形。

## 分析方法

使用 `pdf-lib` 解析两份文件的对象表、Catalog、AcroForm、签名域、页面注释与内容流，统计：

- 文件修订次数（`%%EOF`、`/Prev`、`startxref`）
- Catalog 顶层键、`AcroForm`、`SigFlags`
- `/Type /Sig` 签名字典及 `/SubFilter`、`/Filter`、`/ByteRange`、`/Contents`
- 页面 `/Annots`（`/Stamp`、`/Widget`）
- 内容流中的 `Tj` / `TJ` / `Do` / `/OC` 等操作符
- 字体、图片对象数量

## 结构对比

| 项目 | 打印前（原件） | 打印后 |
| --- | --- | --- |
| Producer | `Suwell OFD convertor; modified using iText® 5.4.3; modified using ESS-PDF 1.7.0` | `PDFium` |
| 修订次数 | 2 个 `%%EOF`，存在 `/Prev`（签名作为增量更新追加） | 1 个，全量重建 |
| Catalog | `/Metadata`、`/Type`、`/AcroForm`、`/Pages` | 仅 `/Type`、`/Pages` |
| AcroForm | 存在 | 不存在 |
| SigFlags | `3` | 无 |
| 签名字段 | 1 个 `/FT /Sig` | 无 |
| 页面注释 | `/Stamp` + `/Widget`（`/FT /Sig`） | 无 |
| 内容流 `Do` | 1 | 2（多出的是被拍平的印章外观 Form XObject） |
| 文字操作符 | `Tj` × 1、`TJ` × 9 | `Tj` × 1、`TJ` × 9（文字未栅格化） |
| 字体 | 8 个（含未嵌入的 Helvetica / ZapfDingbats） | 6 个（丢弃未用字体，中文字体子集保留） |
| 图片对象 | 0 | 0（印章为矢量外观，不是位图） |
| 签名对象 | AcroForm → Widget → Sig，可被遍历 | 残留一个孤立 `/Type /Sig` 对象，但无任何页面 / AcroForm 引用 |

原件签名字典关键字段：

```
/SubFilter /GM.sm2seal
/Filter    /GM.PKILite
/ByteRange [0 269291 400365 5698]
/Contents  65536 字节（内嵌 "Beijing SM2 CA" 证书链）
```

## Adobe 报错的成因

1. `GM.sm2seal` / `GM.PKILite` 是国密 SM2 电子签章的私有格式，Acrobat 没有对应验签模块，打开时会尝试解析并报签名异常 / 无法验证。
2. 文件存在活动的 `AcroForm` + `SigFlags=3` + `/FT /Sig` Widget，Acrobat 明确将其视为签名域，必然触发验签。
3. 原件由 OFD 转换、iText、ESS-PDF 多次处理，签名以增量更新形式追加，签名覆盖范围与后续修订的关系更容易触发 Acrobat 的完整性告警。

## Chrome 虚拟打印做了什么

Chrome 的打印 → 另存为 PDF 走 PDFium / Skia 打印管线，逐页重新绘制成新 PDF，而不是复制原对象：

- 丢弃 `AcroForm`、签名域、签名 Widget、`/Metadata`、页面注释层。
- 将 `/Stamp` 注释的外观（`/AP`）渲染进页面内容流，所以红色印章仍然可见。
- 生成单 revision、新的 Producer 与创建时间。
- 签名字典即使被复制，也只是不可达的孤儿对象，Acrobat 不会去验。
- 文字仍以矢量文字输出（`Tj`/`TJ` 数量一致），所以依旧可编辑。

因此，打印后的文件本质上是**一份没有数字签名的新文档**，印章只是普通图形。

## 对我们实现的含义

不需要走浏览器打印这种重路径。直接剥离签名结构即可达到“不再报签名错误”的效果，同时保留更多原始信息：

- 删除 `AcroForm.SigFlags`
- 删除 `Fields` 中的 `/FT /Sig` 字段
- 将页面 `/Annots` 中的签名 Widget 降级为普通 `/Stamp` 注释，保留 `/AP` 外观（红章与审批部门文字都在这里），避免把印章一起删掉
- 不把 `/AP` 外观流直接 `Do` 进页面内容：签章厂商的 Appearance 常包含嵌套 Form XObject、文本与 SMask 混排，Acrobat 会因此报「本页面上存在错误」；保留为注释外观时渲染路径与原文件一致
- 对降级后的注释规范化 `/Rect`（部分签章写入 `y0 > y1` 的反向矩形），避免注释上下翻转
- 删除 Catalog 的 `/Perms`（认证签名权限）
- 保留 `/Stamp` 注释、原文字、字体与元数据

当前实现位于 `electron/pdf/processor.ts` 的 `stripSignatureObjects()`，并在检测报告里区分：

- 源文件带签名、输出已剥离：`warn`
- 输出仍残留签名结构：`error`
- 源文件无签名：`info`

## 风险与边界

- **不等同于签名有效**：剥离后印章只是图形，失去电子签章的法律效力。
- 若业务要求有效签章，必须在修改完成后使用证书重新签章，无法“修复”原签名。
- 浏览器打印会丢失表单域、注释、书签 / 链接、XMP 元数据，复杂版式可能重排；不适合作为生产流程。
- 不同签章厂商的 `/SubFilter` 与证书链不同，本分析结论针对 `GM.sm2seal` 样本。
- 本工具只做结构检测，不做密码学校验；`SigFlags` 存在不代表签名有效，反之亦然。

## 复现

两份样本放在本地 `tests/` 目录（已在 `.gitignore` 中排除，不随仓库分发）。可用任意 PDF 解析工具对比上表字段；本项目的回归脚本 `scripts/verify-processor.mjs` 覆盖了带 `SigFlags` 样本的处理与残留校验。
