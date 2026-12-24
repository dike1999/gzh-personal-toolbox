import PdfStatus from '../../../components/PdfStatus'
import { AlertTriangle, Check, Copy, FileText, FolderOpen, Printer, RotateCcw, Save, SlidersHorizontal } from 'lucide-react'
import type { VirtualPrintModel } from '../useVirtualPrint'
import './PrintSettings.css'
import ParameterPresets from '../../../components/ParameterPresets'
import type { PrintPreset } from '../useVirtualPrint'

export default function PrintSettings({ vm }: { vm: VirtualPrintModel }) {
  const { files, previewFile, running, progress, suffix, outputDir } = vm
  const copy = vm.outputMode === 'suffix'
  const name = previewFile?.name.replace(/\.pdf$/i, '') ?? '文档'
  const missingSuffix = copy && !vm.outputSuffix

  return (
    <section className="vp-settings" aria-label="打印设置">
      <h2><SlidersHorizontal size={17} />打印设置</h2>
      <div className="vp-fields">
        <ParameterPresets<PrintPreset>
          storageKey="toolbox.presets.virtual-print"
          value={{ outputMode: vm.outputMode, suffix: vm.suffix, outputDir: vm.outputDir, openAfterSave: vm.openAfterSave }}
          onApply={vm.applyPreset}
          disabled={running}
          label="打印参数预设"
        />
        <div className="vp-field">
          <span>保存方式</span>
          <div className="vp-modes" role="group" aria-label="保存方式">
            <button aria-pressed={copy} disabled={running} onClick={() => vm.setOutputMode('suffix')}>
              <Copy size={15} />另存副本
            </button>
            <button aria-pressed={!copy} disabled={running} onClick={() => vm.setOutputMode('overwrite')}>
              <Save size={15} />覆盖原文件
            </button>
          </div>
        </div>
        {copy ? <>
          <label className="vp-field">
            <span>文件名后缀</span>
            <input disabled={running} value={suffix} aria-invalid={missingSuffix} placeholder="-已处理"
              onChange={event => vm.setSuffix(event.target.value)} />
            {missingSuffix ? <small role="alert">请填写有效的文件名后缀</small> : (
              <span className="vp-example" title={name + vm.outputSuffix + '.pdf'}>
                <FileText size={14} />
                <span>{name}</span><b>{vm.outputSuffix}</b>.pdf
              </span>
            )}
          </label>
          <div className="vp-field">
            <span>输出位置</span>
            <div className="vp-location">
              <button disabled={running} title={outputDir || '选择输出目录'} onClick={vm.handlePickOutputDir}>
                <FolderOpen size={17}/><span>{outputDir || '原文件所在目录'}</span><b>更改</b>
              </button>
              {outputDir && <button onClick={vm.resetOutputDir} disabled={running}
                aria-label="恢复原文件目录" title="恢复原文件目录"><RotateCcw size={15} /></button>}
            </div>
          </div>
        </> : (
          <p className="vp-warning" role="alert"><AlertTriangle size={16} />{vm.outputHint}</p>
        )}
        <label className="vp-toggle">
          <span>完成后打开 PDF</span>
          <input type="checkbox" role="switch" checked={vm.openAfterSave && files.length <= 1} disabled={running || files.length > 1}
            onChange={event => vm.setOpenAfterSave(event.target.checked)} />
        </label>
        {files.length > 1 && <p className="vp-single">仅单文件可用</p>}
        {vm.hasSignature && <p className="vp-warning" role="alert">
          <AlertTriangle size={16} />当前 PDF 含数字签名，处理后原签名将失效。
        </p>}
      </div>
      <div className="vp-run">
        <PdfStatus job={vm.job} progress={progress} resume={vm.resume} />
        {copy && <div className="vp-safe"><Check size={14} />保留原文件</div>}
        {running ? <button onClick={vm.cancel}>取消任务</button> : <button disabled={!vm.targetCount || running || missingSuffix || !!vm.job.recovery} onClick={vm.handleStart}>
          <Printer size={18} />
          {vm.job.checked.length ? '打印勾选项' : '开始虚拟打印'}
          {files.length > 1 && <span>（{vm.targetCount}）</span>}
        </button>}
      </div>
    </section>
  )
}
