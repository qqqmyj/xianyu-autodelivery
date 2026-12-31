import React from 'react';

/** GlassParamSliderDef 描述一个玻璃参数滑块的元数据与取值区间。 */
export interface GlassParamSliderDef {
  /** key 是参数在参数对象中的字段名。 */
  key: string;
  /** label 是显示给用户的参数名。 */
  label: string;
  /** min 是滑块最小值。 */
  min: number;
  /** max 是滑块最大值。 */
  max: number;
  /** unit 是数值后缀（% 或 px）。 */
  unit: string;
}

/** GlassParamsPanelProps 描述玻璃调参面板所需的标题、滑块与回调。 */
export interface GlassParamsPanelProps {
  /** ariaPrefix 是滑块无障碍名称前缀（液态玻璃 / 磨砂玻璃）。 */
  ariaPrefix: string;
  /** title 是面板顶部的说明标题。 */
  title: string;
  /** sliders 是当前玻璃模式对应的参数滑块定义。 */
  sliders: GlassParamSliderDef[];
  /** values 是当前参数值映射。 */
  values: Record<string, number>;
  /** onChange 在拖动某个滑块时提交新的参数值。 */
  onChange: (key: string, value: number) => void;
  /** onReset 把当前模式参数恢复默认。 */
  onReset: () => void;
}

/** GlassParamsPanel 是底栏玻璃行下方按需展开的调参面板，液态与磨砂共用同一套布局。 */
const GlassParamsPanel: React.FC<GlassParamsPanelProps> = ({ ariaPrefix, title, sliders, values, onChange, onReset }) => (
  <div id="glass-params" className="xhy-glass-params px-4 pb-3 pt-2">
    <div className="flex items-center justify-between">
      <span className="text-[12px] font-medium text-muted">{title}</span>
      <button
        type="button"
        onClick={/* 把当前模式的四项参数恢复到默认观感。 */ onReset}
        className="min-h-[28px] rounded-full px-2 text-[12px] font-medium text-brand active:bg-surface-subtle"
      >
        恢复默认
      </button>
    </div>
    <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2.5">
      {sliders.map(/* slider 是当前渲染的参数滑块。 */ slider => (
        <label key={slider.key} className="block">
          <span className="flex items-center justify-between text-[11px] font-medium text-muted">
            <span>{slider.label}</span>
            <span className="font-mono text-[11px] tabular-nums text-ink">{values[slider.key]}{slider.unit}</span>
          </span>
          <input
            type="range"
            min={slider.min}
            max={slider.max}
            step={1}
            value={values[slider.key]}
            aria-label={`${ariaPrefix}${slider.label}`}
            onChange={/* 拖动时实时更新对应参数并立即应用到底栏。 */ event => onChange(slider.key, Number(event.target.value))}
            className="mt-1 h-1.5 w-full cursor-pointer"
            style={{ accentColor: 'rgb(var(--color-success-500))' }}
          />
        </label>
      ))}
    </div>
  </div>
);

export default GlassParamsPanel;
