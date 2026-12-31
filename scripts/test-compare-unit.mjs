import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { compareCharText } from '../src/pages/fileCompare/lib/diff.ts'
import { buildPageFields } from '../src/pages/fileCompare/lib/fields.ts'
import { compareDocuments } from '../src/pages/fileCompare/lib/align.ts'
import { sharedOcrPages } from '../src/pages/fileCompare/lib/pageLayout.ts'
import {
  CHECKBOX_PAD, applyCheckboxReviews, compareCheckboxPatches,
} from '../src/pages/fileCompare/lib/checkboxReview.ts'
import {
  extractDocIdentity,
  extractFilenameDate,
  resolveSourceIdentity,
} from '../src/pages/fileCompare/lib/identity.ts'
import {
  addCalibrationRule,
  makeCalibrationRegion,
  matchFieldRegions,
  sanitizeCalibrationRules,
} from '../src/pages/fileCompare/lib/calibration.ts'
import {
  applyRoleOverrides,
  countDiffsByPage,
  filterDiffs,
  filterSuppressedDiffs,
  isFixedSymbolDiff,
  sortFilledFirst,
} from '../src/pages/fileCompare/lib/report.ts'

const meta = {
  id: 'p1-field',
  page: 1,
  location: '第 1 页 · 字段',
  isFilled: true,
  highlighted: false,
  hasOcr: false,
  orderY: 0,
  orderX: 0,
}

function run(id, text, box, source = 'text') {
  return {
    id,
    text,
    box: { x0: box[0], y0: box[1], x1: box[2], y1: box[3] },
    source,
    score: source === 'ocr' ? 0.99 : 1,
  }
}

function pageData(runs, extra = {}) {
  return {
    page: 1,
    width: 595,
    height: 842,
    runs,
    checkboxes: [],
    highlights: [],
    hLines: [],
    ...extra,
  }
}

function docData(runs) {
  return { name: 'synthetic.pdf', path: '/synthetic.pdf', pages: [pageData(runs)] }
}

function charsOf(text) {
  return Array.from(text).map((ch) => ({ ch, box: { x0: 0, y0: 0, x1: 1, y1: 1 } }))
}

function makeDiff(id, { isFilled = true, type = '文字不符', hasOcr = false, matchUncertain = false, page = 1 } = {}) {
  return {
    id,
    page,
    location: id,
    type,
    isFilled,
    highlighted: false,
    hasOcr,
    matchUncertain,
    aText: '',
    bText: '',
    aSpans: [],
    bSpans: [],
    reason: '',
    marksA: [],
    marksB: [],
    orderY: 0,
    orderX: 0,
  }
}

test('固定内容符号差异识别与过滤', () => {
  const fixedSymbol = makeDiff('fixed-symbol', { isFilled: false, type: '空格符号不符' })
  const filledSymbol = makeDiff('filled-symbol', { isFilled: true, type: '空格符号不符' })
  const fixedText = makeDiff('fixed-text', { isFilled: false, type: '文字不符' })
  assert.equal(isFixedSymbolDiff(fixedSymbol), true)
  assert.equal(isFixedSymbolDiff(filledSymbol), false)
  assert.equal(isFixedSymbolDiff(fixedText), false)
  assert.deepEqual(
    filterSuppressedDiffs([fixedSymbol, filledSymbol, fixedText]).map((diff) => diff.id),
    ['filled-symbol', 'fixed-text'],
  )
})

test('分块失衡且有同位置锚点的少文本页才共用 OCR 区域，左右交换不改变触发', () => {
  const a = { ...pageData([
    run('a', '校验码：A100002', [50, 70, 136, 83]),
    run('b', '申请日期：2026', [55, 100, 147, 116]),
  ], { page: 3 }), regionCount: 46 }
  const b = { ...a, regionCount: 10, runs: [
    run('c', '校验码：B900004', [51, 71, 135, 82]),
    run('d', '申请日期：2027', [56, 101, 147, 117]),
  ] }
  assert.deepEqual([...sharedOcrPages([a], [b])], [3])
  assert.deepEqual([...sharedOcrPages([b], [a])], [3])
  assert.equal(sharedOcrPages([a], [{ ...b, regionCount: 24 }]).size, 0)
  assert.equal(sharedOcrPages([a], [{ ...b, width: 615 }]).size, 0)
  assert.equal(sharedOcrPages([a], [{ ...b, runs: [run('x', '不可对应的标题', [310, 500, 400, 520])] }]).size, 0)
  assert.equal(sharedOcrPages([a], [{ ...b, runs: [...b.runs, run('rich', '内容'.repeat(110), [0, 0, 90, 10])] }]).size, 0)
  assert.equal(sharedOcrPages([a], [b, { ...b, page: 4 }]).size, 0)
})

test('共同区域 OCR 仅认出图块的第一行时补认第二行，已完整识别时不重复 OCR', async (t) => {
  const width = 120
  const height = 170
  const ops = { save: 1, restore: 2, transform: 3, paintImageXObject: 4 }
  const texts = new Map([[15, 'Same first line'], [30, 'Batch Code: A100002'], [45, 'Batch Code: B900004'], [60, 'Same last line']])
  const calls = []
  let partial = true
  const fixture = {
    pdf: (id) => {
      const regions = [[12, 34, 104, 84], [12, 94, 104, 114]]
      if (id === 1) for (let i = 0; i < 12; i++) {
        const x = 8 + i % 4 * 27
        const y = 124 + Math.floor(i / 4) * 12
        regions.push([x, y, x + 16, y + 6])
      }
      const page = {
        getViewport: ({ scale }) => ({ width: width * scale, height: height * scale, scale }),
        getOperatorList: async () => ({
          fnArray: regions.flatMap(() => [ops.save, ops.transform, ops.paintImageXObject, ops.restore]),
          argsArray: regions.flatMap(([x0, y0, x1, y1]) => [[], [x1 - x0, 0, 0, y1 - y0, x0, height - y1], [], []]),
        }),
        getTextContent: async () => ({ items: ['Example Form', 'Source Copy'].map((str, i) => ({
          str, width: 56, height: 6, transform: [1, 0, 0, 1, 12, height - 12 - i * 12],
        })) }),
        getAnnotations: async () => [],
        cleanup: () => {},
        render: ({ canvasContext, viewport }) => {
          canvasContext.marks = [[20, 41, 55, 47, 15], [20, 65, 62, 72, id === 1 ? 30 : 45], [20, 101, 55, 107, 60]]
            .map(([x0, y0, x1, y1, shade]) => [x0 * viewport.scale, y0 * viewport.scale, x1 * viewport.scale, y1 * viewport.scale, shade])
          return { promise: Promise.resolve() }
        },
      }
      return { numPages: 1, getPage: async () => page, destroy: async () => {} }
    },
    recognize: async (rgba, w) => {
      const whole = w === width * 4
      calls.push(whole ? 'page' : 'block')
      const found = new Map()
      for (let i = 0; i < rgba.length; i += 4) {
        const shade = rgba[i]
        if (!texts.has(shade) || (whole && partial && (shade === 30 || shade === 45))) continue
        const x = i / 4 % w
        const y = Math.floor(i / 4 / w)
        let box = found.get(shade)
        if (!box) found.set(shade, box = { x0: x, y0: y, x1: x + 1, y1: y + 1 })
        box.x0 = Math.min(box.x0, x)
        box.x1 = Math.max(box.x1, x + 1)
        box.y1 = Math.max(box.y1, y + 1)
      }
      return [...found].map(([shade, box]) => ({ text: texts.get(shade), score: 0.99, box }))
    },
  }
  const oldDocument = globalThis.document
  globalThis.compareOcrFixture = fixture
  globalThis.document = {
    createElement: () => {
      const context = {
        fillRect: () => {},
        getImageData(x, y, w, h) {
          const data = new Uint8ClampedArray(w * h * 4).fill(255)
          for (const [x0, y0, x1, y1, shade] of context.marks) {
            for (let row = Math.max(y0, y); row < Math.min(y1, y + h); row++) {
              for (let col = Math.max(x0, x); col < Math.min(x1, x + w); col++) {
                const i = ((row - y) * w + col - x) * 4
                data.fill(shade, i, i + 3)
              }
            }
          }
          return { data, width: w, height: h }
        },
      }
      return { getContext: () => context }
    },
  }
  t.after(() => {
    delete globalThis.compareOcrFixture
    if (oldDocument === undefined) delete globalThis.document
    else globalThis.document = oldDocument
  })

  // Use the real page planning, extraction, and comparison with deterministic OCR output.
  const extractUrl = new URL('../src/pages/fileCompare/lib/extract.ts', import.meta.url)
  const mocks = new Map([
    ['pdfjs-dist', `export const OPS = ${JSON.stringify(ops)};
      export const GlobalWorkerOptions = {}, AnnotationMode = { DISABLE: 0 }, Util = { transform: (_, matrix) => matrix };
      export const getDocument = ({ data }) => ({ promise: Promise.resolve(globalThis.compareOcrFixture.pdf(data[0])) });`],
    ['pdfjs-dist/build/pdf.worker.min.mjs?url', 'export default "";'],
    ['../../../lib/ocr', 'export const prepareOcr = async () => {}; export const recognizeImage = (...args) => globalThis.compareOcrFixture.recognize(...args);'],
  ])
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === extractUrl.href) {
        if (mocks.has(specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mocks.get(specifier)), shortCircuit: true }
        if (specifier === '../../../lib/device') return nextResolve(`${specifier}.ts`, context)
      }
      return nextResolve(specifier, context)
    },
  })
  const { extractDocumentPair } = await import(extractUrl.href).finally(() => hook.deregister())
  const file = (id) => ({ bytes: Uint8Array.of(id), name: `sample-${id}.pdf`, path: `/synthetic/sample-${id}.pdf` })
  const compare = async (left, right, serial, expectedBlocks) => {
    calls.length = 0
    const progress = new Map()
    const { a, b } = await extractDocumentPair(file(left), file(right), serial, (side, p) => {
      if (p.phase === 'ocr') {
        assert.ok(p.done <= p.total)
        progress.set(side, p)
      }
    })
    const { diffs } = compareDocuments(a, b)
    assert.equal(diffs.length, 1, '同一图块的第二行真差异不能漏报')
    assert.equal(diffs[0].type, '文字不符')
    assert.match(diffs[0].aText, left === 1 ? /A100002/ : /B900004/)
    assert.match(diffs[0].bText, right === 1 ? /A100002/ : /B900004/)
    assert.equal(calls.filter(call => call === 'page').length, 2)
    assert.equal(calls.filter(call => call === 'block').length, expectedBlocks)
    assert.equal(progress.size, 2)
    for (const { done, total } of progress.values()) assert.equal(done, total)
  }
  await compare(1, 2, true, 2)
  await compare(2, 1, false, 2)
  partial = false
  await compare(1, 2, false, 0)
})

function checkboxPatch({ shift = 0, frame = true, tick = null } = {}) {
  const side = 40
  const width = side + CHECKBOX_PAD * 2
  const gray = new Uint8Array(width * width).fill(255)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const i = (y + CHECKBOX_PAD) * width + x + CHECKBOX_PAD + shift
    if (frame && (x < 2 || x >= side - 2 || y < 2 || y >= side - 2)) gray[i] = 0
    if (tick !== null && y >= 16 && y < 23 && x >= 13 && x < 24) gray[i] = tick
  }
  return { gray, width, height: width }
}

test('原图复查接受小位移的相同框，保留真实勾选变化，空白或浅色近似笔画不当作相同', () => {
  const empty = checkboxPatch()
  const checked = checkboxPatch({ tick: 0, shift: 3 })
  assert.deepEqual(compareCheckboxPatches(empty, checkboxPatch({ shift: 2 }), false), { kind: 'same' })
  assert.deepEqual(compareCheckboxPatches(empty, checked, false), { kind: 'state', checked: true, dx: 3, dy: 0 })
  assert.deepEqual(compareCheckboxPatches(checked, empty, true), { kind: 'state', checked: false, dx: -3, dy: 0 })
  assert.equal(compareCheckboxPatches(empty, checkboxPatch({ frame: false }), false), undefined)
  assert.equal(compareCheckboxPatches(empty, checkboxPatch({ tick: 196 }), false), undefined)
})

test('单侧勾选框默认待确认；复查只消除同状态项，补出真勾选差异及对侧定位', () => {
  const a = docData([run('a', '检测选项', [26, 80, 110, 91])])
  const b = docData([run('b', '检测选项', [26, 80, 110, 91])])
  const box = { x0: 126, y0: 79, x1: 140, y1: 93 }
  a.pages[0].checkboxes.push({ id: 'cb-a', source: 'vector', checked: false, box })
  const base = compareDocuments(a, b)
  assert.equal(base.diffs.length, 1)
  const [pending] = base.diffs
  assert.equal(pending.matchUncertain, true)
  assert.match(pending.reason, /仅一侧找到勾选框/)
  assert.deepEqual(filterDiffs('exact', base.diffs, new Set()), [])
  assert.deepEqual(filterDiffs('uncertain', base.diffs, new Set()), [pending])
  const same = applyCheckboxReviews(base, new Map([[pending.id, { kind: 'same' }]]))
  assert.deepEqual(same.diffs, [])
  assert.deepEqual(same.pageDiffCounts, [0])
  const otherBox = { ...box, x0: box.x0 + 1, x1: box.x1 + 1 }
  const changed = applyCheckboxReviews(base, new Map([[pending.id, { kind: 'state', checked: true, box: otherBox }]]))
  assert.equal(changed.diffs[0].type, '勾选不符')
  assert.equal(changed.diffs[0].matchUncertain, false)
  assert.deepEqual(changed.diffs[0].rectB, otherBox)
  assert.match(changed.diffs[0].bText, /☑/)
})

test('筛选支持全部、填写、表单固定、精确与待复核', () => {
  const diffs = [
    makeDiff('filled'),
    makeDiff('fixed', { isFilled: false }),
    makeDiff('ocr', { hasOcr: true }),
    makeDiff('uncertain', { matchUncertain: true }),
  ]
  const reviewed = new Set(['ocr'])
  assert.deepEqual(filterDiffs('all', diffs, reviewed).map((diff) => diff.id), ['filled', 'fixed', 'ocr', 'uncertain'])
  assert.deepEqual(filterDiffs('filled', diffs, reviewed).map((diff) => diff.id), ['filled', 'ocr', 'uncertain'])
  assert.deepEqual(filterDiffs('fixed', diffs, reviewed).map((diff) => diff.id), ['fixed'])
  assert.deepEqual(filterDiffs('exact', diffs, reviewed).map((diff) => diff.id), ['filled', 'fixed', 'uncertain'])
  assert.deepEqual(filterDiffs('pending', diffs, reviewed).map((diff) => diff.id), [])
  assert.deepEqual(filterDiffs('uncertain', diffs, reviewed).map((diff) => diff.id), ['uncertain'])
})

test('角色校正与页码统计', () => {
  const diffs = [makeDiff('a', { page: 1 }), makeDiff('b', { isFilled: false, page: 2 })]
  const applied = applyRoleOverrides(diffs, new Map([['a', false]]))
  assert.equal(applied[0].isFilled, false)
  assert.equal(applied[1], diffs[1])
  assert.deepEqual(countDiffsByPage(applied, 3), [1, 1, 0])
  assert.deepEqual(
    countDiffsByPage([{ ...makeDiff('merged'), pages: [1, 3] }], 4),
    [1, 0, 1, 0],
  )
  assert.deepEqual(
    applyRoleOverrides(diffs, new Map([['b', false]])).map((diff) => diff.isFilled),
    [true, false],
  )
})

test('角色校正后填写内容固定置顶', () => {
  const diffs = [
    makeDiff('a', { isFilled: false }),
    makeDiff('b', { isFilled: true }),
    makeDiff('c', { isFilled: false }),
    makeDiff('d', { isFilled: true }),
  ]
  const overridden = applyRoleOverrides(
    diffs,
    new Map([
      ['a', true],
      ['b', false],
    ]),
  )
  assert.deepEqual(sortFilledFirst(overridden).map((diff) => diff.id), ['a', 'd', 'b', 'c'])
})

test('文本层严格区分标点与漏字', () => {
  const punct = compareCharText(charsOf('10'), charsOf('10.'), meta)
  assert.ok(punct)
  assert.equal(punct.type, '空格符号不符')
  assert.ok(punct.bSpans.some((span) => span.kind === 'space' && span.text.includes('.')))

  const missing = compareCharText(
    charsOf('1001,1002,1003,1004'),
    charsOf('1001,1002,1004'),
    meta,
  )
  assert.ok(missing)
  assert.equal(missing.type, '文字不符')
  assert.ok(missing.aSpans.some((span) => span.kind === 'removed' && span.text.includes('1003')))
})

test('涉及 OCR 的字段忽略纯空格，纯文本字段仍严格上报空格差异', () => {
  const ocrA = run('a', 'Alpha 42', [100, 100, 180, 112], 'ocr')
  const ocrB = run('b', 'Alpha42', [100, 100, 172, 112], 'ocr')
  assert.equal(compareDocuments(docData([ocrA]), docData([ocrB])).diffs.length, 0)

  const textA = run('a', 'Alpha 42', [100, 100, 180, 112], 'text')
  assert.equal(compareDocuments(docData([textA]), docData([ocrB])).diffs.length, 0)

  const textB = run('b', 'Alpha42', [100, 100, 172, 112], 'text')
  const textOnly = compareDocuments(docData([textA]), docData([textB])).diffs
  assert.equal(textOnly.length, 1)
  assert.equal(textOnly[0].type, '空格符号不符')
})

test('同一 OCR 区域被拆成重叠的同行框会合并并补空格', () => {
  const line1 = run('l1', '美国美敦力施美敦股份有限公司', [50, 100, 400, 112], 'ocr')
  line1.group = 'p1-r1'
  const line2 = run('l2', 'Medtronic Xomed,', [50, 114, 280, 126], 'ocr')
  line2.group = 'p1-r1'
  const line3 = run('l3', 'Inc.', [278, 114, 330, 126], 'ocr')
  line3.group = 'p1-r1'
  const fields = buildPageFields(pageData([line1, line2, line3])).fields
  const merged = fields.find((field) => field.text.includes('Medtronic Xomed, Inc.'))
  assert.ok(merged)
  assert.equal(fields.some((field) => field.text === 'Inc.'), false)
})

test('同一 OCR 区域的相邻短行合并，不同区域不合并', () => {
  const line1 = run('a', '一次性使用神经刺激探头', [100, 100, 300, 112], 'ocr')
  line1.group = 'p1-r1'
  const line2 = run('b', 'Nim Probe', [100, 114, 180, 126], 'ocr')
  line2.group = 'p1-r1'
  const same = buildPageFields(pageData([line1, line2])).fields
  assert.ok(same.some((field) => field.text === '一次性使用神经刺激探头 Nim Probe'))

  const other1 = run('c', '植入式心脏起搏器', [100, 200, 260, 212], 'ocr')
  other1.group = 'p1-r2'
  const other2 = run('d', 'Medtronic Inc', [100, 214, 220, 226], 'ocr')
  other2.group = 'p1-r3'
  const separate = buildPageFields(pageData([other1, other2])).fields
  assert.equal(separate.some((field) => field.text.includes('植入式心脏起搏器Medtronic')), false)
})

test('同行被拆开的文件名 run 会合并并补空格，标签与数值不合并', () => {
  const part1 = run('n1', 'CH1.4 附件1', [38.4, 439.8, 88.7, 448.8])
  const part2 = run('n2', '纠错内容声明.docx', [95.7, 439.8, 172.5, 448.8])
  const fnFields = buildPageFields(pageData([part1, part2])).fields
  assert.ok(fnFields.some((field) => field.text === 'CH1.4 附件1 纠错内容声明.docx'))
  assert.equal(fnFields.some((field) => field.text === 'CH1.4 附件1'), false)

  const label = run('l', '注册人所在地', [108, 600, 162, 609])
  const value = run('v', '美国', [173.4, 600, 191.4, 609])
  const separate = buildPageFields(pageData([label, value])).fields
  assert.ok(separate.some((field) => field.text === '注册人所在地'))
  assert.ok(separate.some((field) => field.text === '美国'))
})

test('OCR 段落不会吞并下方相邻文本层行', () => {
  const ocr = run(
    'ocr',
    '（二）提请国家药监局医疗器械注册管理司向有关部门和申请人所在地的医疗器械监督管理部门进行通报;',
    [64.8, 611.4, 500, 626.6],
    'ocr',
  )
  ocr.group = 'p1-r1'
  const text = run(
    'text',
    '本申请人已认真阅读并知晓上述内容，以及违反有关合规要求带来的后果。本次不勾选',
    [74, 646.5, 520, 657],
  )
  const fields = buildPageFields(pageData([ocr, text])).fields
  assert.ok(fields.some((field) => field.text === ocr.text))
  assert.ok(fields.some((field) => field.text === text.text))
  assert.equal(fields.some((field) => field.text.includes('通报;本申请人')), false)
})

test('同值校验码跨页合并为一条，不同值不合并', () => {
  const makePage = (pageNo, code) => ({
    ...pageData([
      run(`label-${pageNo}`, '校验码：', [100, 60, 160, 72]),
      run(`code-${pageNo}`, code, [170, 60, 300, 72], 'ocr'),
    ]),
    page: pageNo,
  })
  const docFor = (pages) => ({ name: 'synthetic.pdf', path: '/synthetic.pdf', pages })
  const sameA = docFor([1, 2, 3, 4].map((pageNo) => makePage(pageNo, 'NEW123456')))
  const sameB = docFor([1, 2, 3, 4].map((pageNo) => makePage(pageNo, 'OLD123456')))
  const result = compareDocuments(sameA, sameB)
  assert.equal(result.diffs.length, 1)
  assert.equal(result.diffs[0].location, '第 1–4 页 · 校验码')
  assert.deepEqual(result.diffs[0].pages, [1, 2, 3, 4])
  assert.deepEqual(result.pageDiffCounts, [1, 1, 1, 1])

  const mixedA = docFor([1, 2].map((pageNo) => makePage(pageNo, 'NEW123456')))
  const mixedB = docFor([makePage(1, 'OLD123456'), makePage(2, 'OTHER654321')])
  const mixed = compareDocuments(mixedA, mixedB)
  assert.equal(mixed.diffs.length, 2)
  assert.equal(mixed.diffs.some((diff) => diff.pages), false)
})

test('OCR 字段忽略全半角标点差异，文本层仍严格区分', () => {
  const ocrMeta = { ...meta, hasOcr: true }
  assert.equal(compareCharText(charsOf('（五）示例条款'), charsOf('(五)示例条款'), ocrMeta), null)
  assert.equal(compareCharText(charsOf('英文： Road 31'), charsOf('英文: Road 31'), ocrMeta), null)
  assert.equal(compareCharText(charsOf('（五）示例条款'), charsOf('(五)示例条款'), meta)?.type, '空格符号不符')
  const removed = compareCharText(charsOf('10.'), charsOf('10'), ocrMeta)
  assert.ok(removed)
  assert.equal(removed.type, '空格符号不符')
})

test('OCR 混合全半角括号的列表项不会被并入上一段', () => {
  const line1 = run('a', '（二）第一项内容；', [60, 100, 300, 110], 'ocr')
  const line2 = run('b', '(三）第二项内容。', [60, 120, 280, 130], 'ocr')
  const fields = buildPageFields(pageData([line1, line2])).fields
  assert.ok(fields.some((field) => field.text === line1.text))
  assert.ok(fields.some((field) => field.text === line2.text))
  assert.equal(fields.some((field) => field.text === line1.text + line2.text), false)
})

test('首行缩进段落的短回行仍会并入同一字段', () => {
  const line1 = run('l1', '本申请表中所申报的内容和所附资料均真实、合法。如有不实之处，我单位愿意负相应的法律责任，并承担由此产生的一', [57, 100, 539, 109])
  const line2 = run('l2', '切后果。', [38, 110, 74, 119])
  const fields = buildPageFields(pageData([line1, line2])).fields
  assert.ok(fields.some((field) => field.text === line1.text + line2.text))
})

test('区域校准可校正文字字段的填写内容角色', () => {
  const docA = docData([
    run('label-a', 'Name:', [60, 100, 110, 112]),
    run('value-a', 'Alice', [120, 100, 170, 112]),
  ])
  const docB = docData([
    run('label-b', 'Name:', [60, 100, 110, 112]),
    run('value-b', 'Alicia', [120, 100, 180, 112]),
  ])
  const base = compareDocuments(docA, docB)
  const baseDiff = base.diffs.find((diff) => diff.location.includes('Name'))
  assert.ok(baseDiff)
  assert.equal(baseDiff.isFilled, true)
  assert.ok(base.fieldRegionsA[0].some((region) => region.role === 'value' && region.kind === 'field'))

  const fixedRule = makeCalibrationRegion(1, { x0: 115, y0: 95, x1: 190, y1: 118 }, 595, 842, 'fixed')
  const fixed = compareDocuments(docA, docB, [fixedRule])
  assert.equal(fixed.diffs.find((diff) => diff.location.includes('Name'))?.isFilled, false)
  assert.ok(fixed.fieldRegionsA[0].some((region) => region.role === 'fixed'))

  const valueRule = makeCalibrationRegion(1, { x0: 115, y0: 95, x1: 190, y1: 118 }, 595, 842, 'value')
  const restored = compareDocuments(docA, docB, [fixedRule, valueRule])
  assert.equal(restored.diffs.find((diff) => diff.location.includes('Name'))?.isFilled, true)
})

test('区域校准可校正勾选项角色', () => {
  const checkboxBox = { x0: 100, y0: 200, x1: 116, y1: 216 }
  const pageA = pageData([], {
    checkboxes: [{ id: 'a1', box: checkboxBox, checked: true, source: 'vector' }],
  })
  const pageB = pageData([], {
    checkboxes: [{ id: 'b1', box: checkboxBox, checked: false, source: 'vector' }],
  })
  const docA = { name: 'a.pdf', path: '/a.pdf', pages: [pageA] }
  const docB = { name: 'b.pdf', path: '/b.pdf', pages: [pageB] }
  const base = compareDocuments(docA, docB)
  const baseDiff = base.diffs.find((diff) => diff.type === '勾选不符')
  assert.ok(baseDiff)
  assert.equal(baseDiff.isFilled, true)
  const rule = makeCalibrationRegion(1, { x0: 95, y0: 195, x1: 125, y1: 221 }, 595, 842, 'fixed')
  const fixed = compareDocuments(docA, docB, [rule])
  assert.equal(fixed.diffs.find((diff) => diff.type === '勾选不符')?.isFilled, false)
})

test('校准规则会校验输入并覆盖同区域旧规则', () => {
  const rule = makeCalibrationRegion(1, { x0: 100, y0: 200, x1: 200, y1: 240 }, 595, 842, 'fixed')
  assert.deepEqual(sanitizeCalibrationRules([rule, { ...rule, x0: 2, x1: 3 }, null]), [rule])
  const next = addCalibrationRule([rule], { ...rule, role: 'value' })
  assert.equal(next.length, 1)
  assert.equal(next[0].role, 'value')
  const regions = [{
    box: { x0: 100, y0: 200, x1: 200, y1: 240 },
    hitBox: { x0: 60, y0: 195, x1: 210, y1: 245 },
    role: 'value',
    kind: 'field',
  }]
  assert.equal(matchFieldRegions(regions, { x0: 70, y0: 200, x1: 150, y1: 230 }, 595, 842).length, 1)
})

test('冒号标签不会吞并后续正文段落', () => {
  const salutation = run('s', '示例说明：', [60, 200, 150, 210])
  const line1Text = '这是一段用于验证跨行段落归并逻辑的合成文本，不包含任何真实业务字段，'
  const line2Text = '也不包含个人信息。'
  const line1 = run('l1', line1Text, [70, 220, 500, 230], 'ocr')
  const line2 = run('l2', line2Text, [60, 240, 300, 250], 'ocr')
  const fields = buildPageFields(pageData([salutation, line1, line2])).fields
  assert.ok(fields.some((field) => field.text === line1Text + line2Text))
  assert.equal(fields.some((field) => field.text === line1Text), false)
})

test('OCR 漏掉列表标记时按缩进拆行', () => {
  const item1 = run('a', '（一）合成测试条款一；', [70, 300, 210, 310], 'ocr')
  const item2 = run('b', '合成测试条款二用于验证缩进拆行逻辑', [95, 318, 520, 328], 'ocr')
  const fields = buildPageFields(pageData([item1, item2])).fields
  assert.ok(fields.some((field) => field.text === item1.text))
  assert.ok(fields.some((field) => field.text === item2.text))
  assert.equal(fields.some((field) => field.text === item1.text + item2.text), false)
})

test('表格单元格标签可按横线区域关联到顶部数值', () => {
  const label = run('label', '示例字段', [50, 180, 110, 190])
  const value = run('value', '1001,1002,1003,1004', [120, 100, 280, 110], 'ocr')
  const hLines = [
    { y: 80, x0: 36, x1: 552 },
    { y: 240, x0: 36, x1: 552 },
    { y: 700, x0: 36, x1: 552 },
  ]
  const fields = buildPageFields(pageData([label, value], { hLines })).fields
  const field = fields.find((item) => item.text === value.text)
  assert.ok(field)
  assert.equal(field.label, '示例字段')
})

test('冒号标签仍能配对下一行的短数值', () => {
  const label = run('code-label', '示例编号：', [100, 60, 160, 72])
  const value = run('code-value', 'TEST-CODE-0001', [170, 85, 300, 96], 'ocr')
  const fields = buildPageFields(pageData([label, value])).fields
  const paired = fields.find((field) => field.text === value.text)
  assert.ok(paired)
  assert.equal(paired.label, '示例编号')
  assert.equal(paired.role, 'value')
})

test('OCR 标签搭配文本层数值时，差值不标记为图片识别', () => {
  const label = run('code-label', '示例编号：', [100, 60, 160, 72], 'ocr')
  const value = run('code-value', 'TEST-CODE-0002', [170, 85, 280, 96], 'text')
  const fields = buildPageFields(pageData([label, value])).fields
  const paired = fields.find((field) => field.text === value.text)
  assert.ok(paired)
  assert.equal(paired.label, '示例编号')
  assert.equal(paired.hasOcr, false)
  assert.equal(paired.labelHasOcr, true)

  const ocrValue = run('code-value-ocr', 'TEST-CODE-0003', [170, 85, 280, 96], 'ocr')
  const ocrFields = buildPageFields(pageData([label, ocrValue])).fields
  const pairedOcr = ocrFields.find((field) => field.text === ocrValue.text)
  assert.ok(pairedOcr)
  assert.equal(pairedOcr.hasOcr, true)
})

test('页面插入后按内容对齐，后续页面不整体错位', () => {
  const makePage = (text) => pageData([run(text, text, [60, 100, 260, 112])])
  const docA = {
    name: 'a.pdf', path: '/a.pdf', pages: [makePage('第一张'), makePage('第二张')],
  }
  const docB = {
    name: 'b.pdf', path: '/b.pdf', pages: [makePage('第一张'), makePage('插入页'), makePage('第二张')],
  }
  const result = compareDocuments(docA, docB)
  assert.deepEqual(result.pageNumbersA, [1, null, 2])
  assert.deepEqual(result.pageNumbersB, [1, 2, 3])
  assert.equal(result.diffs.filter((diff) => diff.location === '第 3 页').length, 0)
})

test('低置信度 OCR 差异进入低置信度标记', () => {
  const lowA = run('a', 'Alpha', [100, 100, 180, 112], 'ocr')
  lowA.score = 0.4
  const highB = run('b', 'Beta', [100, 100, 180, 112], 'ocr')
  const result = compareDocuments(docData([lowA]), docData([highB]))
  assert.equal(result.diffs.length, 1)
  assert.equal(result.diffs[0].lowConfidence, true)
  assert.equal(result.diffs[0].matchUncertain, false)
  assert.match(result.diffs[0].reason, /置信度偏低/)
})

test('候选字段位置接近时显式标记匹配待确认', () => {
  const labelA = run('label-a', '名称:', [40, 100, 90, 112])
  const valueA = run('value-a', 'Alpha', [100, 100, 150, 112])
  const labelB1 = run('label-b1', '名称:', [40, 100, 90, 112])
  const valueB1 = run('value-b1', 'Alphb', [100, 100, 150, 112])
  const labelB2 = run('label-b2', '名称:', [45, 100, 95, 112])
  const valueB2 = run('value-b2', 'Alphc', [105, 100, 155, 112])
  const result = compareDocuments(
    docData([labelA, valueA]),
    docData([labelB1, valueB1, labelB2, valueB2]),
  )
  assert.ok(result.diffs.some((diff) => diff.matchUncertain))
  assert.ok(result.diffs.filter((diff) => diff.matchUncertain).every((diff) => /匹配关系需人工确认/.test(diff.reason)))
})

test('文件名日期保留原样并过滤非法日期', () => {
  assert.equal(extractFilenameDate('示例申请表20261217.pdf'), '20261217')
  assert.equal(extractFilenameDate('示例医疗器械20261222-标黄的重点核对.pdf'), '20261222')
  assert.equal(extractFilenameDate('示例申请表 2026-12-17.pdf'), '2026-12-17')
  assert.equal(extractFilenameDate('示例申请表2026年12月17日.pdf'), '2026年12月17日')
  assert.equal(extractFilenameDate('示例申请表.pdf'), '')
  assert.equal(extractFilenameDate('申请表20261399.pdf'), '')
})

test('从带日期文件提取校验码、注册证号与产品名称', () => {
  const runs = [
    run('code-label', '校验码：', [100, 60, 160, 72], 'ocr'),
    run('code-value', 'TESTCODE12345', [170, 60, 300, 72], 'ocr'),
    run('name-label', '产品名称：', [100, 100, 160, 112]),
    run('name-value', '示例医疗器械', [170, 100, 300, 112]),
    run('cert-label', '注册证编号：', [100, 140, 190, 152], 'ocr'),
    run('cert-value', '国械注进20990000001', [200, 140, 380, 152], 'ocr'),
  ]
  const doc = { ...docData(runs), name: '示例医疗器械20261222-标黄的重点核对.pdf' }
  const identity = extractDocIdentity(doc, [buildPageFields(pageData(runs))])
  assert.deepEqual(identity, {
    date: '20261222',
    verifyCode: 'TESTCODE12345',
    certNo: '国械注进20990000001',
    productName: '示例医疗器械',
  })
})

test('未识别到注册证号时留空', () => {
  const runs = [
    run('code-label', '校验码：', [100, 60, 160, 72], 'ocr'),
    run('code-value', 'TESTCODE67890', [170, 60, 300, 72], 'ocr'),
    run('name-label', '产品名称：', [100, 100, 160, 112]),
    run('name-value', '示例医疗器械', [170, 100, 300, 112]),
  ]
  const identity = extractDocIdentity(docData(runs), [buildPageFields(pageData(runs))])
  assert.equal(identity.verifyCode, 'TESTCODE67890')
  assert.equal(identity.certNo, '')
  assert.equal(identity.productName, '示例医疗器械')
  assert.equal(identity.date, '')
})

test('字段值混入后续标签时能截断', () => {
  const runs = [
    run('code', '校验码：TESTCODE12345示例机构', [100, 60, 360, 72], 'ocr'),
    run('name', '产品名称：示例医疗器械申请人：Example Inc.', [100, 100, 400, 112], 'ocr'),
    run('cert', '注册证编号：国械注进20990000001注册人：ExampleInc.', [100, 140, 420, 152], 'ocr'),
  ]
  const identity = extractDocIdentity(docData(runs), [buildPageFields(pageData(runs))])
  assert.equal(identity.verifyCode, 'TESTCODE12345')
  assert.equal(identity.certNo, '国械注进20990000001')
  assert.equal(identity.productName, '示例医疗器械')
})

test('字段来源自动规则与手动指定', () => {
  const a = { date: '20261217', verifyCode: 'AAA', certNo: '', productName: 'A产品' }
  const b = { date: '', verifyCode: 'BBB', certNo: '', productName: 'B产品' }
  assert.equal(resolveSourceIdentity('auto', a, b).source, 'a')
  assert.equal(resolveSourceIdentity('auto', b, a).source, 'b')
  assert.equal(resolveSourceIdentity('auto', b, { ...a, date: '' }).source, 'b')
  assert.equal(resolveSourceIdentity('a', b, a).source, 'a')
  assert.equal(resolveSourceIdentity('b', a, b).source, 'b')
  const sameA = { ...a, date: '20261222' }
  const sameB = { ...b, date: '20261222' }
  assert.equal(resolveSourceIdentity('auto', sameA, sameB).source, 'b')
  const newerB = { ...sameB, date: '20261223' }
  assert.equal(resolveSourceIdentity('auto', sameA, newerB).source, 'b')
  assert.equal(resolveSourceIdentity('auto', newerB, sameA).source, 'a')
})
