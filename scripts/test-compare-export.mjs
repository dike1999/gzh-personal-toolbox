import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import {
  buildExportPayload,
  folderHint,
  locationDetail,
  pairKey,
  resolveComboIdentity,
} from '../src/pages/fileCompare/lib/records.ts'
import { buildCompareWorkbook } from '../electron/compare/workbook.ts'

function makeDiff(id, overrides = {}) {
  return {
    id,
    page: 1,
    location: '第 1 页 · 校验码',
    type: '文字不符',
    isFilled: true,
    highlighted: false,
    hasOcr: true,
    lowConfidence: false,
    matchUncertain: false,
    aText: '旧值',
    bText: '新值',
    aSpans: [{ kind: 'replace', text: '旧' }, { kind: 'equal', text: '值' }],
    bSpans: [{ kind: 'replace', text: '新' }, { kind: 'equal', text: '值' }],
    reason: '说明',
    marksA: [],
    marksB: [],
    orderY: 10,
    orderX: 10,
    ...overrides,
  }
}

function makeResult(diffs) {
  return {
    pageCount: 2,
    pageCountA: 2,
    pageCountB: 2,
    pageSizesA: [{ width: 595, height: 842 }, { width: 595, height: 842 }],
    pageSizesB: [{ width: 595, height: 842 }, { width: 595, height: 842 }],
    pageNumbersA: [1, 2],
    pageNumbersB: [1, 2],
    highlightsA: [[], []],
    highlightsB: [[], []],
    fieldRegionsA: [[], []],
    fieldRegionsB: [[], []],
    diffs,
    pageDiffCounts: [1, 2],
    ocrRegions: 1,
    warnings: [],
    identityA: { date: '', verifyCode: 'AAA111', certNo: '', productName: 'A产品' },
    identityB: {
      date: '20261222',
      verifyCode: 'TESTCODE12345',
      certNo: '国械注进20990000001',
      productName: '示例医疗器械',
    },
  }
}

function makeCombo() {
  const diffs = [
    makeDiff('d1', {
      page: 1,
      orderY: 10,
      type: '漏填',
      hasOcr: false,
      aText: '应填',
      bText: '',
      aSpans: [{ kind: 'removed', text: '应填' }],
      bSpans: [],
    }),
    makeDiff('d2', { page: 2, orderY: 20 }),
    makeDiff('d3', {
      page: 2,
      orderY: 30,
      type: '空格符号不符',
      isFilled: false,
      hasOcr: false,
      aText: '10.',
      bText: '10',
      aSpans: [{ kind: 'space', text: '.' }],
      bSpans: [],
    }),
  ]
  const version = {
    id: 'v1',
    createdAt: Date.parse('2026-12-27T09:00:00+08:00'),
    files: {
      a: {
        path: '/projA/示例申请表.pdf',
        name: '示例申请表.pdf',
        size: 100,
        pageCount: 2,
        folderHint: folderHint('/projA/示例申请表.pdf'),
      },
      b: {
        path: '/projB/示例申请表20261222.pdf',
        name: '示例申请表20261222.pdf',
        size: 120,
        pageCount: 2,
        folderHint: folderHint('/projB/示例申请表20261222.pdf'),
      },
    },
    result: makeResult(diffs),
    review: {
      reviewedIds: ['d2'],
      roleOverrides: [],
      suppressFixedSymbolDiffs: true,
    },
  }
  return {
    id: 'c1',
    key: pairKey(version.files.a.path, version.files.b.path),
    createdAt: version.createdAt,
    versions: [version],
    bestVersionId: 'v1',
    fieldSource: 'auto',
    manualFields: null,
    selected: true,
  }
}

function plainValue(cell) {
  const value = cell.value
  if (value == null) return ''
  return typeof value === 'object' && !(value instanceof Date) ? '' : value
}

function richRuns(cell) {
  const value = cell.value
  if (!value || typeof value !== 'object' || !Array.isArray(value.richText)) return []
  return value.richText.map((run) => ({
    text: run.text,
    bold: Boolean(run.font?.bold),
    color: run.font?.color?.argb ?? '',
  }))
}

test('路径提示与组合键不区分 A/B 顺序', () => {
  assert.equal(folderHint('/data/项目A/20261217/示例申请表.pdf'), '项目A / 20261217')
  assert.equal(folderHint('C:\\work\\项目B\\示例申请表.pdf'), 'work / 项目B')
  assert.equal(folderHint('示例申请表.pdf'), '')
  assert.equal(pairKey('/a.pdf', '/b.pdf'), pairKey('/b.pdf', '/a.pdf'))
})

test('组合字段自动取带日期文件，手动模式覆盖四列', () => {
  const combo = makeCombo()
  const auto = resolveComboIdentity(combo)
  assert.equal(auto.source, 'b')
  assert.deepEqual(auto.fields, {
    date: '20261222',
    verifyCode: 'TESTCODE12345',
    certNo: '国械注进20990000001',
    productName: '示例医疗器械',
  })
  const manual = resolveComboIdentity({
    ...combo,
    fieldSource: 'manual',
    manualFields: { date: '20261222', verifyCode: '手填校验码', certNo: '', productName: '手填产品' },
  })
  assert.equal(manual.source, 'manual')
  assert.equal(manual.fields.verifyCode, '手填校验码')
  assert.equal(manual.fields.productName, '手填产品')
  const forcedA = resolveComboIdentity({ ...combo, fieldSource: 'a' })
  assert.equal(forcedA.source, 'a')
  assert.equal(forcedA.fields.verifyCode, 'AAA111')
})

test('导出载荷应用复核状态、隐藏固定符号差异并带差异片段', () => {
  const payload = buildExportPayload([makeCombo()], Date.parse('2026-12-27T09:30:00+08:00'))
  assert.equal(payload.combos.length, 1)
  const exported = payload.combos[0]
  assert.equal(exported.seq, 1)
  assert.equal(exported.versionLabel, 'V1（最佳）')
  assert.equal(exported.identityFile, 'b')
  assert.equal(exported.identity.verifyCode, 'TESTCODE12345')
  assert.deepEqual(exported.diffs.map((diff) => diff.location), ['校验码', '校验码'])
  assert.deepEqual(exported.diffs.map((diff) => diff.page), [1, 2])
  assert.equal(exported.diffs[0].type, '漏填')
  assert.deepEqual(exported.diffs[0].aSpans, [{ kind: 'removed', text: '应填' }])
  assert.deepEqual(exported.diffs[0].bSpans, [])
  assert.equal(exported.diffs[1].reviewed, true)
  assert.deepEqual(exported.diffs[1].aSpans, [{ kind: 'replace', text: '旧' }, { kind: 'equal', text: '值' }])
  assert.equal(exported.diffs.some((diff) => diff.type === '空格符号不符'), false)
})

test('跨页合并的校验码位置在导出时保留页码范围', () => {
  assert.equal(locationDetail('第 1 页 · 校验码'), '校验码')
  assert.equal(locationDetail('第 1–4 页 · 校验码'), '校验码（第 1–4 页）')
  assert.equal(locationDetail('第 1、3 页 · 校验码'), '校验码（第 1、3 页）')
})

test('Excel 主表每条差异占上下两行，差异文字着色且四列只挂在带日期文件行', async () => {
  const payload = buildExportPayload([makeCombo()], Date.parse('2026-12-27T09:30:00+08:00'))
  const buffer = await buildCompareWorkbook(payload)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['差异明细', '比对汇总'])

  const detail = workbook.getWorksheet('差异明细')
  const detailHeaders = detail.getRow(1).values.slice(1)
  assert.deepEqual(detailHeaders, [
    '组合编号',
    '版本',
    '页码',
    '位置/字段',
    '差异类型',
    '文件',
    '文件名',
    '所在文件夹',
    '填写内容',
    '差异说明',
    '识别状态',
    '日期',
    '校验码',
    '注册证号',
    '产品名称',
  ])
  assert.deepEqual(detailHeaders.slice(-4), ['日期', '校验码', '注册证号', '产品名称'])
  assert.equal(detail.rowCount, 5)

  assert.equal(plainValue(detail.getCell(2, 1)), 1)
  assert.equal(plainValue(detail.getCell(2, 2)), 'V1（最佳）')
  assert.equal(plainValue(detail.getCell(2, 3)), 1)
  assert.equal(plainValue(detail.getCell(2, 4)), '校验码')
  assert.equal(plainValue(detail.getCell(2, 5)), '漏填')
  assert.equal(plainValue(detail.getCell(2, 6)), '文件 A')
  assert.equal(plainValue(detail.getCell(2, 7)), '示例申请表.pdf')
  assert.equal(detail.getCell(2, 9).fill.fgColor.argb, 'FFFDECEC')
  assert.deepEqual(richRuns(detail.getCell(2, 9)), [
    { text: '应填', bold: true, color: 'FFC62828' },
  ])
  assert.equal(plainValue(detail.getCell(2, 11)), '精确文本')
  assert.equal(plainValue(detail.getCell(2, 12)), '')
  assert.equal(plainValue(detail.getCell(2, 13)), '')
  assert.equal(plainValue(detail.getCell(2, 14)), '')
  assert.equal(plainValue(detail.getCell(2, 15)), '')
  assert.equal(detail.getCell(2, 1).isMerged, true)
  assert.equal(detail.getCell(3, 1).isMerged, true)

  assert.equal(plainValue(detail.getCell(3, 6)), '文件 B')
  assert.equal(plainValue(detail.getCell(3, 7)), '示例申请表20261222.pdf')
  assert.equal(detail.getCell(3, 9).fill.fgColor.argb, 'FFEAF7EF')
  assert.deepEqual(richRuns(detail.getCell(3, 9)), [
    { text: '（空）', bold: false, color: 'FF8A8F98' },
  ])
  assert.equal(plainValue(detail.getCell(3, 12)), '20261222')
  assert.equal(plainValue(detail.getCell(3, 13)), 'TESTCODE12345')
  assert.equal(plainValue(detail.getCell(3, 14)), '国械注进20990000001')
  assert.equal(plainValue(detail.getCell(3, 15)), '示例医疗器械')
  assert.equal(detail.getCell(3, 12).fill.fgColor.argb, 'FFF4F7FB')

  assert.equal(plainValue(detail.getCell(4, 3)), 2)
  assert.equal(plainValue(detail.getCell(4, 5)), '文字不符')
  assert.deepEqual(richRuns(detail.getCell(4, 9)), [
    { text: '旧', bold: true, color: 'FFC62828' },
    { text: '值', bold: false, color: 'FF1F2937' },
  ])
  assert.deepEqual(richRuns(detail.getCell(5, 9)), [
    { text: '新', bold: true, color: 'FF0F7B4F' },
    { text: '值', bold: false, color: 'FF1F2937' },
  ])
  assert.equal(plainValue(detail.getCell(5, 11)), 'OCR（已复核）')
  assert.equal(plainValue(detail.getCell(5, 12)), '20261222')

  const summary = workbook.getWorksheet('比对汇总')
  const summaryHeaders = summary.getRow(1).values.slice(1)
  assert.equal(summaryHeaders.length, 17)
  assert.equal(summaryHeaders[15], 'OCR 待复核')
  assert.equal(summaryHeaders[16], '勾选待确认')
  assert.equal(summaryHeaders.includes('校验码'), false)
  const summaryRow = summary.getRow(2).values.slice(1)
  assert.equal(summaryRow[0], 1)
  assert.equal(summaryRow[1], 'V1（最佳）')
  assert.equal(summaryRow[9], 2)
  assert.equal(summaryRow[10], 1)
  assert.equal(summaryRow[12], 1)
  assert.equal(summaryRow[15], 0)
})

test('无差异组合也占上下两行并在带日期文件行显示四列', async () => {
  const combo = makeCombo()
  combo.versions[0].result.diffs = []
  combo.versions[0].review = { reviewedIds: [], roleOverrides: [], suppressFixedSymbolDiffs: false }
  const payload = buildExportPayload([combo])
  const buffer = await buildCompareWorkbook(payload)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  const detail = workbook.getWorksheet('差异明细')
  assert.equal(detail.rowCount, 3)
  assert.equal(plainValue(detail.getCell(2, 5)), '无差异')
  assert.equal(plainValue(detail.getCell(2, 6)), '文件 A')
  assert.equal(plainValue(detail.getCell(2, 12)), '')
  assert.equal(plainValue(detail.getCell(3, 6)), '文件 B')
  assert.equal(plainValue(detail.getCell(3, 12)), '20261222')
  assert.equal(plainValue(detail.getCell(3, 13)), 'TESTCODE12345')
  assert.equal(plainValue(detail.getCell(3, 14)), '国械注进20990000001')
  assert.equal(plainValue(detail.getCell(3, 15)), '示例医疗器械')
})

test('勾选待确认不计为勾选状态不符，也不标成精确文本', async () => {
  const combo = makeCombo()
  combo.versions[0].result.diffs = [
    makeDiff('pending', { type: '勾选不符', hasOcr: false, matchUncertain: true, orderY: 10 }),
    makeDiff('changed', { type: '勾选不符', hasOcr: false, matchUncertain: false, orderY: 20 }),
  ]
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await buildCompareWorkbook(buildExportPayload([combo])))
  const detail = workbook.getWorksheet('差异明细')
  assert.equal(plainValue(detail.getCell(2, 5)), '勾选待确认')
  assert.equal(plainValue(detail.getCell(2, 11)), '匹配待确认')
  assert.equal(plainValue(detail.getCell(4, 5)), '勾选不符')
  const summary = workbook.getWorksheet('比对汇总')
  assert.equal(plainValue(summary.getCell(2, 15)), 1)
  assert.equal(plainValue(summary.getCell(2, 17)), 1)
})
