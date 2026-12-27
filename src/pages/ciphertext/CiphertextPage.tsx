import './CiphertextPage.css'
import OcrBootOverlay from '../../components/OcrBootOverlay'
import { useOcrBooting } from '../../hooks/useOcrBooting'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'
import { OCR_BOOT_SOURCE } from '../../lib/ocrStatus'
import CiphertextToolbar from './components/CiphertextToolbar'
import CiphertextFileTable from './components/CiphertextFileTable'
import CiphertextPreview from './components/CiphertextPreview'
import CiphertextPlanPanel from './components/CiphertextPlanPanel'
import { useCiphertext } from './useCiphertext'

export default function CiphertextPage() {
  const model = useCiphertext()
  const bootingOcr = useOcrBooting(OCR_BOOT_SOURCE)
  useToolShortcuts('ciphertext', {
    open: model.running ? undefined : model.pickFiles,
    start: model.running ? undefined : model.run,
    cancel: model.running ? model.cancel : undefined,
  })

  return (
    <div className="cipher-page">
      <div className="cipher-scroll">
        <CiphertextToolbar model={model} />
        <CiphertextPlanPanel model={model} />
        <CiphertextPreview
          items={model.previews}
          issues={model.issues}
          running={model.running}
          overrides={model.overrides}
          onToggleKeep={model.toggleKeep}
          templatePages={model.templatePages}
          manualRanges={model.manualRanges}
          manualRects={model.manualRects}
          rectTemplates={model.rectTemplates}
          manualModes={model.manualModes}
          forceStandardModes={model.forceStandardModes}
          analyses={model.analyses}
          pageCursors={model.pageCursors}
          totalPages={model.totalPages}
          onSetTemplate={model.setTemplatePage}
          onSetManualRange={model.setManualRange}
          onAddRect={model.addRect}
          onClearPage={model.clearPage}
          onSetRectTemplate={model.setRectTemplatePage}
          onToggleManualMode={model.toggleManualMode}
          onToggleForceStandard={model.toggleForceStandard}
          onViewPage={model.viewPage}
        />
        <CiphertextFileTable
          model={{
            files: model.files,
            running: model.running,
            showInFolder: model.showInFolder,
            onPreview: model.previewFile,
            onRework: model.rework,
            onRemove: model.remove,
          }}
        />
      </div>
      {bootingOcr && model.running && <OcrBootOverlay />}
    </div>
  )
}
