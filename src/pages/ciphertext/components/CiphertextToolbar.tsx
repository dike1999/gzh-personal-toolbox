import { FilePlus2, FolderOpen, ScanText, ShieldCheck, Trash2, RotateCcw, StopCircle } from 'lucide-react'
import type { CiphertextModel } from '../useCiphertext'
import './CiphertextToolbar.css'
import ParameterPresets from '../../../components/ParameterPresets'
import type { CiphertextPreset } from '../useCiphertext'

export default function CiphertextToolbar({ model }: { model: CiphertextModel }) {
  return (
    <header className="cipher-header">
      <h1>密文遮盖</h1>
      <ParameterPresets<CiphertextPreset>
        storageKey="toolbox.presets.ciphertext"
        value={{ standardColumn: model.standardColumn, resultNumbers: model.resultNumbers, ocr: model.ocr, ratio: model.ratio, outputSuffix: model.outputSuffix, startPage: model.startPage, endPage: model.endPage }}
        onApply={model.applyPreset}
        disabled={model.running}
        label="密文参数预设"
      />
      <div className="cipher-actions">
        <button className="cipher-btn" onClick={model.pickFiles} disabled={model.running}>
          <FilePlus2 size={15} />选择文件
        </button>
        <button className="cipher-btn" onClick={model.pickFolder} disabled={model.running}>
          <FolderOpen size={15} />选择文件夹
        </button>
        <button
          className="cipher-btn"
          onClick={model.clear}
          disabled={model.running || !model.files.length}
        >
          <Trash2 size={15} />清空
        </button>
        <button
          className="cipher-btn"
          onClick={model.preview}
          disabled={model.running || !model.files.length}
        >
          <ScanText size={15} />识别预览
        </button>
        <button
          className="cipher-btn cipher-btn-primary"
          onClick={model.run}
          disabled={model.running || !model.files.some(file => ['pending', 'error', 'cancelled'].includes(file.status))}
        >
          <ShieldCheck size={15} />开始处理
        </button>
        {model.files.some(file => file.status === 'error') && (
          <button className="cipher-btn" disabled={model.running} onClick={model.retry}><RotateCcw size={15} />仅重试失败项</button>
        )}
        {model.running && (
          <button className="cipher-btn" onClick={model.cancel} disabled={model.cancelling}>
            <StopCircle size={15} />{model.cancelling ? '取消中…' : '取消'}
          </button>
        )}
      </div>
      {model.progress && <div className="cipher-progress" role="status">{model.progress}</div>}
    </header>
  )
}
