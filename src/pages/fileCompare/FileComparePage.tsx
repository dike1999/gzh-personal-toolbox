import './FileComparePage.css'
import CompareDiffPanel from './components/CompareDiffPanel'
import CompareToolbar from './components/CompareToolbar'
import CompareViewer from './components/CompareViewer'
import { useFileCompare } from './useFileCompare'

export default function FileComparePage() {
  const model = useFileCompare()

  return (
    <div className="cmp-page">
      <CompareToolbar model={model} />
      <CompareViewer model={model} />
      <CompareDiffPanel model={model} />
    </div>
  )
}
