import './CiphertextPage.css'
import CiphertextToolbar from './components/CiphertextToolbar'
import CiphertextFileTable from './components/CiphertextFileTable'
import CiphertextPreview from './components/CiphertextPreview'
import CiphertextPlanPanel from './components/CiphertextPlanPanel'
import { useCiphertext } from './useCiphertext'

export default function CiphertextPage() {
  const model = useCiphertext()

  return (
    <div className="cipher-page">
      <CiphertextToolbar model={model} />
      <CiphertextPlanPanel model={model} />
      <CiphertextPreview
        items={model.previews}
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
          showInFolder: model.showInFolder,
          onRework: model.rework,
          onRemove: model.remove,
        }}
      />
      <footer className="cipher-foot">
        <span>文字页命中后转为图片页；扫描页通过本地 OCR 识别后遮盖。</span>
        <span>输出文件名：原名-遮盖版.pdf（后缀可修改）</span>
      </footer>
    </div>
  )
}
