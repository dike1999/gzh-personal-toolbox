import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PDFArray, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { processPdf } from '../electron/pdf/processor.ts'

const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-demo-'))
const outDir = path.join(workDir, 'out')
await fs.mkdir(outDir)

async function makeAnnotPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawText('Hello Body Text', { x: 60, y: 760, size: 14 })

  const annots = PDFArray.withContext(doc.context)
  const annot = doc.context.obj({
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of('Watermark'),
    Rect: [0, 0, 595, 842],
    F: 4,
    Contents: PDFString.of('DEMO WATERMARK'),
  })
  annots.push(doc.context.register(annot))
  page.node.set(PDFName.of('Annots'), annots)

  const file = path.join(workDir, 'annot.pdf')
  await fs.writeFile(file, await doc.save())
  return file
}

async function makeOcgPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawText('Hello OCG Body', { x: 60, y: 760, size: 14 })

  const ocg = doc.context.obj({
    Type: PDFName.of('OCG'),
    Name: PDFString.of('Watermark Layer'),
  })
  const ocgRef = doc.context.register(ocg)
  doc.catalog.set(
    PDFName.of('OCProperties'),
    doc.context.obj({
      OCGs: [ocgRef],
      D: { BaseState: PDFName.of('ON'), ON: [ocgRef] },
    }),
  )

  const file = path.join(workDir, 'ocg.pdf')
  await fs.writeFile(file, await doc.save())
  return file
}

async function makePlainPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawText('Plain PDF', { x: 60, y: 760, size: 14 })
  const file = path.join(workDir, 'plain.pdf')
  await fs.writeFile(file, await doc.save())
  return file
}

async function makeSignedPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawText('Signed PDF', { x: 60, y: 760, size: 14 })
  doc.catalog.set(
    PDFName.of('AcroForm'),
    doc.context.obj({ SigFlags: 1 }),
  )
  const file = path.join(workDir, 'signed.pdf')
  await fs.writeFile(file, await doc.save())
  return file
}

const annotFile = await makeAnnotPdf()
const annotResult = await processPdf(annotFile, outDir)
const annotOut = await PDFDocument.load(await fs.readFile(annotResult.outputPath))
const annots = annotOut.getPage(0).node.Annots()
const remainingWatermarks = []
if (annots) {
  for (let i = 0; i < annots.size(); i += 1) {
    const d = annotOut.context.lookup(annots.get(i))
    if (d?.toString().includes('/Watermark')) remainingWatermarks.push(i)
  }
}
console.log('annot:', {
  removed: annotResult.removedAnnotations,
  pages: annotResult.removedAnnotationPages,
  remainingWatermarks,
  pageCount: annotResult.pageCount,
  output: path.basename(annotResult.outputPath),
})

const ocgFile = await makeOcgPdf()
const ocgResult = await processPdf(ocgFile, outDir)
const ocgOut = await PDFDocument.load(await fs.readFile(ocgResult.outputPath))
const ocp = ocgOut.catalog.lookup(PDFName.of('OCProperties'))
console.log('ocg:', {
  disabledLayers: ocgResult.disabledLayers,
  ocProperties: ocp?.toString().slice(0, 220),
})

const plainFile = await makePlainPdf()
const plainResult = await processPdf(plainFile, outDir)
console.log('plain checks:', plainResult.checks.map((c) => `${c.status}:${c.id}`).join(', '))
console.log('plain output:', path.basename(plainResult.outputPath))

const signedFile = await makeSignedPdf()
const signedResult = await processPdf(signedFile, outDir)
const signatureCheck = signedResult.checks.find((c) => c.id === 'signature')
console.log('signed:', signatureCheck?.status, '|', signedResult.hasSignature)

console.log('outDir:', outDir)
