import { formatSize } from '../../lib/format'
import './VirtualPrintPage.css'
import { FolderIcon } from '../../components/icons'
import type { VirtualPrintModel } from './useVirtualPrint'

interface VirtualPrintPageProps {
  vm: VirtualPrintModel
}

export default function VirtualPrintPage({ vm }: VirtualPrintPageProps) {
  const { previewFile, files, totalBytes, pageCount } = vm

  return (
    <div
      className={`workspace-body${vm.draggingSplit ? ' is-resizing' : ''}`}
      style={{ '--settings-width': `${vm.settingsWidth}px` } as React.CSSProperties}
    >
      <section className="preview-pane">
        <div className="preview-bar">
          <span className="preview-name" title={previewFile?.path}>
            {previewFile?.name ?? '未选择文件'}
          </span>
          <span className="preview-readouts">
            <span className="readout">{files.length} 文件</span>
            <span className="readout">{formatSize(totalBytes)}</span>
            {previewFile && pageCount ? <span className="readout">{pageCount} 页</span> : null}
          </span>
        </div>

        <div className="preview-stage">
          {previewFile ? (
            <iframe
              key={previewFile.path}
              className="pdf-frame"
              title={previewFile.name}
              src={`pdfview://local/?path=${encodeURIComponent(previewFile.path)}`}
            />
          ) : (
            <div className="preview-empty">
              <span className="preview-empty-code">PDF</span>
              <p className="preview-empty-title">还没有待预览的文件</p>
              <span className="preview-empty-hint">
                选择单个、多个 PDF，或一个包含子文件夹的整个目录
              </span>
            </div>
          )}
        </div>
      </section>

      <div
        className={`splitter${vm.draggingSplit ? ' is-dragging' : ''}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整设置面板宽度"
        tabIndex={0}
        onPointerDown={vm.handleSplitterPointerDown}
        onKeyDown={vm.handleSplitterKeyDown}
        onLostPointerCapture={vm.stopDraggingSplit}
        onDoubleClick={vm.resetSplit}
      />

      <section className="settings-pane">
        <div className="field-block">
          <div className="field-label-row">
            <span className="setting-label">选择文件</span>
            <div className="segmented">
              <button
                className={vm.inputMode === 'files' ? 'is-active' : ''}
                onClick={vm.handlePickFiles}
                disabled={vm.running}
              >
                单个 / 多个文件
              </button>
              <button
                className={vm.inputMode === 'folder' ? 'is-active' : ''}
                onClick={vm.handlePickFolder}
                disabled={vm.running}
              >
                整个文件夹
              </button>
            </div>
          </div>

          <div className="pick-summary">
            {vm.inputMode === 'folder' ? (
              vm.folderPath ? (
                <span className="pick-path">
                  {vm.folderPath}
                  <span className="pick-count">
                    {files.length} 个 PDF · {formatSize(totalBytes)}
                  </span>
                </span>
              ) : (
                <span className="pick-placeholder">选择文件夹，自动包含子文件夹中的 PDF</span>
              )
            ) : files.length > 0 ? (
              <span className="pick-path">
                {files.length === 1
                  ? `${files[0].name}${pageCount ? ` · ${pageCount} 页` : ''}`
                  : `共 ${files.length} 个文件`}
                <span className="pick-count">{formatSize(totalBytes)}</span>
              </span>
            ) : (
              <span className="pick-placeholder">选择一个或多个 PDF 文件</span>
            )}
          </div>
        </div>

        {files.length > 0 && (
          <ul className="file-list">
            {files.map((file) => (
              <li
                key={file.path}
                className={`file-item${file.path === previewFile?.path ? ' is-selected' : ''}`}
                onClick={() => vm.setSelectedPath(file.path)}
              >
                <span className="file-item-name" title={file.path}>
                  {file.relativePath || file.name}
                </span>
                <span className="file-item-size">{formatSize(file.size)}</span>
                <button
                  className="file-item-remove"
                  onClick={(event) => {
                    event.stopPropagation()
                    vm.handleRemoveFile(file.path)
                  }}
                  disabled={vm.running}
                  title="移除"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="field-block">
          <span className="setting-label">保存</span>

          <div className="spec-rows">
            <div className="spec-row">
              <span className="spec-key">保存方式</span>
              <div className="segmented">
                <button
                  className={vm.outputMode === 'overwrite' ? 'is-active' : ''}
                  onClick={() => vm.setOutputMode('overwrite')}
                  disabled={vm.running}
                >
                  覆盖原文件
                </button>
                <button
                  className={vm.outputMode === 'suffix' ? 'is-active' : ''}
                  onClick={() => vm.setOutputMode('suffix')}
                  disabled={vm.running}
                >
                  添加后缀
                </button>
              </div>
            </div>

            <div className={`spec-row${vm.outputMode === 'suffix' ? '' : ' is-muted'}`}>
              <span className="spec-key">后缀名</span>
              <input
                className="suffix-input"
                value={vm.suffix}
                onChange={(event) => vm.setSuffix(event.target.value)}
                placeholder="-已处理"
                disabled={vm.running || vm.outputMode !== 'suffix'}
              />
            </div>

            <button
              type="button"
              className={`spec-row spec-row-action${
                vm.outputMode === 'suffix' ? '' : ' is-muted'
              }`}
              onClick={vm.handlePickOutputDir}
              disabled={vm.running || vm.outputMode !== 'suffix'}
            >
              <span className="spec-key">输出位置</span>
                <span className="folder-picker">
                  <span className="folder-path" title={vm.outputDir}>
                    {vm.outputDir || '默认：原文件目录'}
                  </span>
                  <span className="folder-pick-action">
                    <FolderIcon />
                    选择
                  </span>
              </span>
            </button>
          </div>
        </div>

        <label className="check-row">
          <span>处理完成后打开 PDF</span>
          <input
            type="checkbox"
            checked={vm.openAfterSave}
            onChange={(event) => vm.setOpenAfterSave(event.target.checked)}
          />
        </label>

        <div className="settings-hint">
          {files.length === 0
            ? '先选择要处理的 PDF 文件，或选择一个包含 PDF 的文件夹。'
            : `将处理 ${files.length} 个文件：${vm.outputHint}`}
        </div>

        {vm.hasSignature && files.length > 0 && (
          <div className="settings-hint is-warn">
            检测到数字签名：处理后会剥离签名结构，原签名失效，仍可继续执行。
          </div>
        )}

        {vm.running && vm.progress && (
          <div className="batch-progress">
            <div className="batch-progress-head">
              <span>处理进度</span>
              <span className="batch-progress-count">
                {vm.progress.done} / {vm.progress.total}
              </span>
            </div>
            <div
              className="batch-progress-track"
              role="progressbar"
              aria-label="处理进度"
              aria-valuemin={0}
              aria-valuemax={vm.progress.total}
              aria-valuenow={vm.progress.done}
            >
              <span
                className="batch-progress-fill"
                style={{
                  transform: `scaleX(${
                    vm.progress.total > 0
                      ? Math.min(1, vm.progress.done / vm.progress.total)
                      : 0
                  })`,
                }}
              />
            </div>
            <span className="batch-progress-name">
              {vm.progress.currentName || '正在准备…'}
            </span>
          </div>
        )}

        <div className="settings-foot">
          <button className="btn-clear" onClick={vm.handleClear} disabled={vm.running}>
            清空
          </button>
          <button
            className="btn-primary"
            onClick={vm.handleStart}
            disabled={files.length === 0 || vm.running}
          >
            {vm.running
              ? '正在处理…'
              : `开始虚拟打印${files.length > 1 ? `（${files.length}）` : ''}`}
          </button>
        </div>
      </section>
    </div>
  )
}
