import './CiphertextPage.css'
import CiphertextToolbar from './components/CiphertextToolbar'
import CiphertextFileTable from './components/CiphertextFileTable'
import { useCiphertext } from './useCiphertext'

export default function CiphertextPage() {
  const model = useCiphertext()

  return (
    <div className="cipher-page">
      <CiphertextToolbar model={model} />
      <CiphertextFileTable model={model} />
      <footer className="cipher-foot">
        <span>文字页命中后转为图片页；扫描页通过本地 OCR 识别后遮盖。</span>
        <span>输出文件名：原名_密文.pdf</span>
      </footer>
    </div>
  )
}
