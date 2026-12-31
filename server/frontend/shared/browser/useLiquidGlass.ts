import { useCallback, useEffect, useState } from 'react';
import {
	applyLiquidGlassMode, nextFrostedGlassMode, nextLiquidGlassMode, readLiquidGlassMode, writeLiquidGlassMode,
	type LiquidGlassMode,
} from './liquidGlass';
import {
	applyLiquidGlassParams, readLiquidGlassParams, sanitizeLiquidGlassParams, writeLiquidGlassParams,
	type LiquidGlassParams,
} from './liquidGlassParams';

// UseLiquidGlassResult 描述底栏玻璃开关 Hook 暴露给界面的状态与操作。
export interface UseLiquidGlassResult {
	/** mode 是当前玻璃模式：liquid 液态玻璃，frosted 磨砂玻璃，plain 朴素透明玻璃。 */ mode: LiquidGlassMode;
	/** toggle 在液态玻璃与关闭之间切换并持久化。 */ toggle: () => void;
	/** toggleFrosted 在磨砂玻璃与关闭之间切换并持久化。 */ toggleFrosted: () => void;
	/** select 直接选中某个玻璃模式并持久化，供分段控件使用。 */ select: (mode: LiquidGlassMode) => void;
	/** params 是液态玻璃的可调参数，仅作用于液态模式。 */ params: LiquidGlassParams;
	/** updateParams 合并更新液态玻璃参数、写入存储并立即应用。 */ updateParams: (patch: Partial<LiquidGlassParams>) => void;
}

// useLiquidGlass 持有底栏玻璃模式并把模式同步到 <html data-liquid-glass>，供“更多”面板两个开关使用。
export const useLiquidGlass = (): UseLiquidGlassResult => {
	// mode 是当前模式，初始值来自本地存储。
	const [mode, setMode] = useState<LiquidGlassMode>(readLiquidGlassMode);
	// params 是液态玻璃参数，初始值来自本地存储。
	const [params, setParams] = useState<LiquidGlassParams>(readLiquidGlassParams);

	useEffect(/* 当前副作用把模式同步到 <html>，由样式表切换底栏玻璃形态。 */ () => {
		applyLiquidGlassMode(mode);
	}, [mode]);

	useEffect(/* 当前副作用把液态玻璃参数写入根元素 CSS 变量，实时影响底栏外观。 */ () => {
		applyLiquidGlassParams(params);
	}, [params]);

	// updateParams 合并更新参数：同步状态、持久化并立刻应用，拖动滑块时无需等待重渲染。
	const updateParams = useCallback(/* 当前回调接受需要覆盖的参数片段。 */ (patch: Partial<LiquidGlassParams>): void => {
		setParams(/* current 是更新前的完整参数。 */ current => {
			// next 是合并并收敛到合法区间后的新参数。
			const next = sanitizeLiquidGlassParams({ ...current, ...patch });
			writeLiquidGlassParams(next);
			applyLiquidGlassParams(next);
			return next;
		});
	}, []);

	// toggle 是“液态玻璃”开关：计算下一个模式、写入存储并更新状态。
	const toggle = useCallback((): void => {
		setMode(/* current 是切换前的模式，下一个值依赖它。 */ current => {
			// next 是切换后的新模式。
			const next = nextLiquidGlassMode(current);
			writeLiquidGlassMode(next);
			return next;
		});
	}, []);

	// toggleFrosted 是“磨砂玻璃”开关：与液态玻璃互斥，关闭后回到朴素透明玻璃。
	const toggleFrosted = useCallback((): void => {
		setMode(/* current 是切换前的模式，下一个值依赖它。 */ current => {
			// next 是切换后的新模式。
			const next = nextFrostedGlassMode(current);
			writeLiquidGlassMode(next);
			return next;
		});
	}, []);

	// select 是分段控件的选择处理：直接写入目标模式并更新状态。
	const select = useCallback(/* 当前回调接受分段控件选中的模式。 */ (next: LiquidGlassMode): void => {
		setMode(/* 直接用用户选择的模式覆盖当前状态。 */ () => {
			writeLiquidGlassMode(next);
			return next;
		});
	}, []);

	return { mode, toggle, toggleFrosted, select, params, updateParams };
};
