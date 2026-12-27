import './FileComparePage.css'
import OcrBootOverlay from '../../components/OcrBootOverlay'
import { useOcrBooting } from '../../hooks/useOcrBooting'
import { OCR_BOOT_SOURCE } from '../../lib/ocrStatus'
import CompareDiffPanel from './components/CompareDiffPanel'
import CompareRecordsPanel from './components/CompareRecordsPanel'
import CompareToolbar from './components/CompareToolbar'
import CompareViewer from './components/CompareViewer'
import { useFileCompare } from './useFileCompare'
import { useCompareShortcuts } from './useCompareShortcuts'

export default function FileComparePage() {
  const model = useFileCompare()
  const bootingOcr = useOcrBooting(OCR_BOOT_SOURCE) && model.running
  useCompareShortcuts(model)

  return (
    <div className="cmp-page">
      <CompareToolbar model={model} />
      <CompareViewer model={model} />
      <CompareDiffPanel model={model} />
      <CompareRecordsPanel records={model.records} />
      {bootingOcr && <OcrBootOverlay />}
    </div>
  )
}
