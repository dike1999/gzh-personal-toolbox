import './FileComparePage.css'
import OcrBootOverlay from '../../components/OcrBootOverlay'
import { useOcrBooting } from '../../hooks/useOcrBooting'
import CompareDiffPanel from './components/CompareDiffPanel'
import CompareToolbar from './components/CompareToolbar'
import CompareViewer from './components/CompareViewer'
import { useFileCompare } from './useFileCompare'
import { useCompareShortcuts } from './useCompareShortcuts'

export default function FileComparePage() {
  const model = useFileCompare()
  const bootingOcr = useOcrBooting('ppocr') && model.running
  useCompareShortcuts(model)

  return (
    <div className="cmp-page">
      <CompareToolbar model={model} />
      <CompareViewer model={model} />
      <CompareDiffPanel model={model} />
      {bootingOcr && <OcrBootOverlay />}
    </div>
  )
}
