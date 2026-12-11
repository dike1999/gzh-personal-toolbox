import './WatermarkSlider.css'

interface WatermarkSliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix: string
  presets: number[]
  onChange: (value: number) => void
}

export default function WatermarkSlider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  presets,
  onChange,
}: WatermarkSliderProps) {
  const clamp = (next: number) => Math.min(max, Math.max(min, next))

  return (
    <div className="wm-slider">
      <div className="wm-slider-head">
        <span>{label}</span>
        <div className="wm-slider-controls">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(event) => onChange(clamp(Number(event.target.value)))}
          />
          <span className="wm-slider-suffix">{suffix}</span>
          <select
            value=""
            onChange={(event) => {
              if (event.target.value) onChange(clamp(Number(event.target.value)))
            }}
          >
            <option value="">常用</option>
            {presets.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
                {suffix}
              </option>
            ))}
          </select>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
      />
    </div>
  )
}
