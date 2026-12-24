import { LoaderCircle } from 'lucide-react'
import './OcrBootOverlay.css'

interface OcrBootOverlayProps {
  title?: string
  detail?: string
}

export default function OcrBootOverlay({
  title = 'OCR 服务启动中',
  detail = '首次使用需加载本地识别模型，请稍候…',
}: OcrBootOverlayProps) {
  return (
    <div className="ocr-boot-overlay" role="status" aria-live="polite">
      <LoaderCircle className="ocr-boot-spin" size={28} />
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  )
}
