import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSafeFilename,
  cleanExtractedChineseName,
  detectDocumentTypeFromMultipleSources,
  extractCertificateNumberNearestTitle,
  extractProjectNameAcceptanceCorrection,
  extractProductNameFromText,
  extractProductNameCertificate,
  extractProjectName,
  extractReceiptNumberReview,
  runConfigExtraction,
} from '../src/pages/docRename/lib/text.ts'
import { extractDateCertificate } from '../src/pages/docRename/lib/dates.ts'
import { buildDocConfigs } from '../src/pages/docRename/lib/configs.ts'
import {
  OCR_MAX_PIXELS,
  OCR_MIN_SCORE,
  OCR_PAGE_SCALE,
  ocrLinesToPage,
  resolveOcrScale,
} from '../src/pages/docRename/lib/ocrPage.ts'

function ocrLine(text, box, score = 0.99) {
  return {
    text,
    score,
    box: { x0: box[0], y0: box[1], x1: box[2], y1: box[3] },
  }
}

function makeOcrContext(docType, pages, normalText = null) {
  const ocrText = pages.map((page) => page.text).join('\n').trim() || null
  const logs = []
  const ctx = {
    filePath: '/tmp/示例文档.pdf',
    fileName: '示例文档.pdf',
    docType,
    pdf: null,
    bundle: {
      normalText,
      deepText: normalText,
      ocrText,
      useNormal: true,
      useDeep: true,
      useOcr: true,
    },
    getPageData: async () => ({ width: 595, height: 842, text: normalText ?? '', lines: [], rows: [] }),
    getOcrPages: async (maxPages = 2) => pages.slice(0, maxPages),
    getReference: () => null,
    log: (message) => logs.push(message),
  }
  return { ctx, logs }
}

test('项目名称不会把同行的产品名称一起抓进来', () => {
  const text = '项目名称：示例器械甲 产品名称：示例器械甲'
  assert.equal(extractProjectName(text), '示例器械甲')
  assert.equal(cleanExtractedChineseName(extractProjectName(text)), '示例器械甲')
})

test('产品名称不会带入同行的英文名称标签或重复名称', () => {
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙 产品名称（英文）：Sample Device'),
    '示例器械乙',
  )
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙 英文名称：Sample Device'),
    '示例器械乙',
  )
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙示例器械乙'),
    '示例器械乙',
  )
})

test('标签占位匹配会跳过并继续找真正的名称', () => {
  const text = '产品名称（英文）\n产品名称：示例器械乙'
  assert.equal(extractProductNameFromText(text), '示例器械乙')
  assert.equal(
    extractProductNameFromText('产品名称\n产品名称：示例器械乙'),
    '示例器械乙',
  )
  assert.equal(extractProjectName('项目名称：产品名称：示例器械乙'), null)
  assert.equal(extractProductNameFromText('产品名称：申请人：示例公司'), null)
})

test('中文名称清洗会去掉重复标签和完全重复的半段', () => {
  assert.equal(cleanExtractedChineseName('示例器械乙示例器械乙'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('示例器械乙产品名称英文'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('产品名称'), null)
  assert.equal(cleanExtractedChineseName('中文原文英文'), null)
})

test('正常产品名称和项目名称保持不变', () => {
  assert.equal(
    extractProductNameFromText('产品名称：示例器械甲\n申请人：示例公司'),
    '示例器械甲',
  )
  assert.equal(
    extractProjectName('项目名称：示例器械乙\n申请人：示例公司'),
    '示例器械乙',
  )
  assert.equal(cleanExtractedChineseName('示例器械乙'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('示例器械甲'), '示例器械甲')
})

test('文件名相邻重复片段只保留一次', () => {
  assert.equal(buildSafeFilename(['受理通知书', '受理通知书'], '.pdf'), '受理通知书.pdf')
  assert.equal(
    buildSafeFilename(['注册证', '20261222', '国械注进20990000001', '示例器械乙'], '.pdf'),
    '注册证-20261222-国械注进20990000001-示例器械乙.pdf',
  )
})

test('PP-OCRv5 行坐标会换算到 PDF 点坐标，过滤噪声并按行排序', () => {
  const page = ocrLinesToPage([
    ocrLine('批准日期：二〇二六年十二月二十二日', [300, 900, 1200, 960]),
    ocrLine('右列', [600, 300, 900, 360]),
    ocrLine('左列', [300, 300, 600, 360]),
    ocrLine('中华人民共和国医疗器械注册证', [300, 120, 1500, 240]),
    ocrLine('低置信度噪声', [300, 200, 800, 250], OCR_MIN_SCORE - 0.1),
    ocrLine('   ', [300, 400, 800, 450]),
    ocrLine('坏框', [500, 500, 500, 560]),
    ocrLine('⺟亲', [300, 600, 500, 660]),
  ], OCR_PAGE_SCALE)

  assert.deepEqual(page.lines.map((line) => line.text), [
    '中华人民共和国医疗器械注册证',
    '左列',
    '右列',
    '母亲',
    '批准日期：二〇二六年十二月二十二日',
  ])
  assert.equal(page.lines[0].x0, 100)
  assert.equal(page.lines[0].x1, 500)
  assert.equal(page.lines[0].y0, 40)
  assert.equal(page.lines[0].y1, 80)
  assert.equal(page.lines[0].centerY, 60)
  assert.equal(page.text, page.lines.map((line) => line.text).join('\n'))
  assert.equal(ocrLinesToPage([], 1).text, '')
  assert.throws(() => ocrLinesToPage([], 0), /缩放比例/)
  assert.throws(() => ocrLinesToPage([], Number.NaN), /缩放比例/)
})

test('文书 OCR 渲染倍率限制在最大像素预算内', () => {
  assert.equal(resolveOcrScale(595, 842), OCR_PAGE_SCALE)
  assert.ok(Math.abs(resolveOcrScale(2000, 3000) - Math.sqrt(OCR_MAX_PIXELS / 6_000_000)) < 1e-9)
  assert.equal(resolveOcrScale(10000, 10000), 0.75)
  assert.equal(resolveOcrScale(595, 842, 2, 0), 2)
  assert.throws(() => resolveOcrScale(0, 842), /页面尺寸/)
  assert.throws(() => resolveOcrScale(595, 842, 0), /缩放比例/)
})

test('PP-OCRv5 文本可识别注册证并提取四类核心字段', async () => {
  const page = ocrLinesToPage([
    ocrLine('中华人民共和国医疗器械注册证', [240, 120, 1500, 240]),
    ocrLine('注册证编号：国械注进20990000001', [240, 330, 1200, 390]),
    ocrLine('产品名称：示例器械甲', [240, 450, 1000, 510]),
    ocrLine('批准日期：二〇二六年十二月二十二日', [240, 570, 1200, 630]),
  ], OCR_PAGE_SCALE)
  const { ctx, logs } = makeOcrContext('注册证', [page])

  assert.equal(detectDocumentTypeFromMultipleSources('', '', page.text, () => {}), '注册证')
  assert.equal(await extractCertificateNumberNearestTitle(ctx), '国械注进20990000001')
  assert.equal(await extractProductNameCertificate(ctx), '示例器械甲')
  assert.equal(await extractDateCertificate(ctx), '20261222')

  const config = buildDocConfigs(ctx)['注册证']
  const extracted = await runConfigExtraction(ctx, config)
  assert.deepEqual(extracted.results, {
    cert_no: '国械注进20990000001',
    cert_doc_title: '注册证',
    date_str: '20261222',
    product_name: '示例器械甲',
  })
  assert.equal(extracted.newName, '注册证-20261222-国械注进20990000001-示例器械甲.pdf')
  assert.ok(logs.some((message) => message.includes('OCR')))
})

test('PP-OCRv5 文本可识别纠错后变更批件并完成命名', async () => {
  const page = ocrLinesToPage([
    ocrLine('中华人民共和国医疗器械变更注册（备案）文件', [200, 120, 1500, 240]),
    ocrLine('注册证编号：国械注进20990000001', [240, 330, 1200, 390]),
    ocrLine('产品名称：示例器械甲', [240, 450, 1000, 510]),
    ocrLine('批准日期：二〇二六年十二月二十二日', [240, 570, 1200, 630]),
    ocrLine('本文件予以废止', [240, 690, 700, 750]),
  ], OCR_PAGE_SCALE)
  const { ctx } = makeOcrContext('变更批件', [page])

  assert.equal(detectDocumentTypeFromMultipleSources('', '', page.text, () => {}), '变更批件')
  const config = buildDocConfigs(ctx)['变更批件']
  const extracted = await runConfigExtraction(ctx, config)
  assert.deepEqual(extracted.results, {
    cert_no: '国械注进20990000001',
    change_doc_title: '（纠错后）变更批件',
    date_str: '20261222',
    product_name: '示例器械甲',
  })
  assert.equal(extracted.newName, '（纠错后）变更批件-20261222-国械注进20990000001-示例器械甲.pdf')
})

test('OCR 坐标会优先选择标题附近带标签的注册证号', async () => {
  const page = ocrLinesToPage([
    ocrLine('中华人民共和国医疗器械注册证', [240, 120, 1500, 240]),
    ocrLine('国械注进20990000009', [600, 330, 1200, 390]),
    ocrLine('注册证编号：国械注进20990000001', [240, 420, 1200, 480]),
  ], OCR_PAGE_SCALE)
  const { ctx } = makeOcrContext('注册证', [page])
  assert.equal(await extractCertificateNumberNearestTitle(ctx), '国械注进20990000001')
})

test('OCR 空间关系可定位受理号、项目名称和批准日期', async () => {
  const page = ocrLinesToPage([
    ocrLine('受理号：', [240, 300, 420, 360]),
    ocrLine('ABC1234567', [450, 300, 780, 360]),
    ocrLine('项目名称：示例项目甲', [240, 450, 900, 510]),
    ocrLine('批准日期：', [240, 600, 420, 660]),
    ocrLine('二〇二六年十二月二十二日', [450, 600, 1100, 660]),
  ], OCR_PAGE_SCALE)
  const { ctx } = makeOcrContext('审评补正通知书', [page])

  assert.equal(await extractReceiptNumberReview(ctx), 'ABC1234567')
  assert.equal(await extractProjectNameAcceptanceCorrection(ctx), '示例项目甲')
  assert.equal(await extractDateCertificate(ctx), '20261222')
})
