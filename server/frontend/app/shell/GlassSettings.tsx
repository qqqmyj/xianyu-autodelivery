import React, { useState } from 'react';
import { SlidersHorizontal, Sparkles } from 'lucide-react';
import { useLiquidGlass } from '../../shared/browser/useLiquidGlass';
import type { LiquidGlassMode } from '../../shared/browser/liquidGlass';
import { DEFAULT_LIQUID_GLASS_PARAMS, type LiquidGlassParams } from '../../shared/browser/liquidGlassParams';
import { DEFAULT_FROSTED_GLASS_PARAMS, type FrostedGlassParams } from '../../shared/browser/frostedGlassParams';
import { useFrostedGlassParams } from '../../shared/browser/useFrostedGlassParams';
import GlassParamsPanel, { type GlassParamSliderDef } from './GlassParamsPanel';

/** glassOptions 是底栏玻璃质感的分段选项，顺序对应界面从左到右；短标签用于紧凑控件，完整名称用于无障碍。 */
const glassOptions: Array<{ value: LiquidGlassMode; label: string; ariaLabel: string }> = [
  { value: 'liquid', label: '液态', ariaLabel: '液态玻璃' },
  { value: 'frosted', label: '磨砂', ariaLabel: '磨砂玻璃' },
  { value: 'plain', label: '关闭', ariaLabel: '关闭玻璃效果' },
];

/** liquidSliders 是液态玻璃的四项可调参数。 */
const liquidSliders: GlassParamSliderDef[] = [
  { key: 'transparency', label: '通透度', min: 0, max: 100, unit: '%' },
  { key: 'blur', label: '模糊', min: 0, max: 24, unit: 'px' },
  { key: 'speed', label: '流动速度', min: 0, max: 100, unit: '' },
  { key: 'sheen', label: '光泽', min: 0, max: 100, unit: '' },
];

/** frostedSliders 是磨砂玻璃的四项独立可调参数。 */
const frostedSliders: GlassParamSliderDef[] = [
  { key: 'frost', label: '雾化', min: 0, max: 100, unit: '%' },
  { key: 'blur', label: '模糊', min: 6, max: 44, unit: 'px' },
  { key: 'grain', label: '颗粒强度', min: 0, max: 100, unit: '' },
  { key: 'density', label: '颗粒密度', min: 0, max: 100, unit: '' },
];

/** sheetRowIcon 是抽屉行左侧图标底座的统一样式。 */
const sheetRowIcon = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-surface-subtle text-slate-600';

/** GlassSettings 是“更多”抽屉里的底栏玻璃设置行：质感分段 + 同行隐藏式调参入口，按需加载以保持首屏入口轻量。 */
const GlassSettings: React.FC = () => {
  /** liquidGlassMode 是当前底栏玻璃模式，默认液态。 */
  const { mode: liquidGlassMode, select: selectGlassMode, params: liquidParams, updateParams: updateLiquidParams } = useLiquidGlass();
  /** 磨砂参数独立管理并独立保存，与液态参数互不影响。 */
  const { params: frostedParams, updateParams: updateFrostedParams } = useFrostedGlassParams();
  /** paramsOpen 控制调参面板展开；入口收在底栏玻璃行内，默认隐藏，切换模式自动收起。 */
  const [paramsOpen, setParamsOpen] = useState(false);

  /** hasParams 表示当前模式是否有独立可调参数（关闭模式没有）。 */
  const hasParams = liquidGlassMode === 'liquid' || liquidGlassMode === 'frosted';
  /** activePrefix 是当前模式参数滑块无障碍名称前缀。 */
  const activePrefix = liquidGlassMode === 'liquid' ? '液态玻璃' : '磨砂玻璃';

  return (
    <>
      <div className="ios-row ios-row-has-icon">
        <span className={sheetRowIcon}><Sparkles className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
        <span className="whitespace-nowrap text-[15px] font-medium text-ink">底栏玻璃</span>
        <div className="ios-segmented ios-segmented-compact ml-auto shrink-0" role="group" aria-label="底栏玻璃质感">
          {glassOptions.map(/* option 是底栏玻璃的一种质感选项。 */ option => {
            /** active 表示当前选中的玻璃质感。 */
            const active = liquidGlassMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                aria-label={option.ariaLabel}
                onClick={/* 用户点选后切换质感；切换模式时自动收起参数面板，避免把上一模式的参数带到新模式。 */ () => {
                  if (option.value !== liquidGlassMode) setParamsOpen(false);
                  selectGlassMode(option.value);
                }}
                className="ios-segment ios-segment-compact"
              >
                {option.label}
              </button>
            );
          })}
        </div>
        {hasParams && (
          <button
            type="button"
            aria-expanded={paramsOpen}
            aria-controls="glass-params"
            aria-label={`${activePrefix}参数`}
            title={`${activePrefix}参数`}
            onClick={/* 展开或收起当前模式的参数面板，入口与底栏玻璃同一行且默认隐藏。 */ () => setParamsOpen(/* open 是切换前的展开状态。 */ open => !open)}
            className={`ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
              paramsOpen ? 'bg-brand/10 text-brand' : 'text-slate-400 active:bg-surface-subtle'
            }`}
          >
            <SlidersHorizontal className="h-[15px] w-[15px]" strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </div>
      {hasParams && paramsOpen && (
        liquidGlassMode === 'liquid' ? (
          <GlassParamsPanel
            ariaPrefix="液态玻璃"
            title="液态玻璃参数 · 拖动即时生效"
            sliders={liquidSliders}
            values={{ ...liquidParams }}
            onChange={/* 更新液态玻璃参数，独立保存。 */ (key, value) => updateLiquidParams({ [key]: value } as Partial<LiquidGlassParams>)}
            onReset={/* 恢复液态玻璃默认参数。 */ () => updateLiquidParams({ ...DEFAULT_LIQUID_GLASS_PARAMS })}
          />
        ) : (
          <GlassParamsPanel
            ariaPrefix="磨砂玻璃"
            title="磨砂玻璃参数 · 拖动即时生效"
            sliders={frostedSliders}
            values={{ ...frostedParams }}
            onChange={/* 更新磨砂玻璃参数，独立保存。 */ (key, value) => updateFrostedParams({ [key]: value } as Partial<FrostedGlassParams>)}
            onReset={/* 恢复磨砂玻璃默认参数。 */ () => updateFrostedParams({ ...DEFAULT_FROSTED_GLASS_PARAMS })}
          />
        )
      )}
    </>
  );
};

export default GlassSettings;
