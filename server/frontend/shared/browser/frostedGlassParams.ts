// frostedGlassParamsStorageKey 是磨砂玻璃参数的本机存储键；仅保存数值，不含敏感信息，与液态玻璃参数互相独立。
export const frostedGlassParamsStorageKey = 'xiaohuangyu.frosted-glass.params.v1';

// FrostedGlassParams 是磨砂玻璃的四项可调参数：雾化、模糊、颗粒强度、颗粒密度。
export interface FrostedGlassParams {
	/** frost 雾化程度 0~100，越大乳白底色越厚、越不透出背后内容。 */
	frost: number;
	/** blur 背景模糊半径（px），6~44。 */
	blur: number;
	/** grain 颗粒强度 0~100，越大砂砾对比越明显。 */
	grain: number;
	/** density 颗粒密度 0~100，越大颗粒越细密。 */
	density: number;
}

// DEFAULT_FROSTED_GLASS_PARAMS 对应上一版磨砂玻璃的视觉观感，首次打开保持原有样子。
export const DEFAULT_FROSTED_GLASS_PARAMS: FrostedGlassParams = {
	frost: 55,
	blur: 38,
	grain: 65,
	density: 60,
};

// clampParam 把任意输入收敛到合法整数区间，避免被篡改的存储值破坏样式。
const clampParam = (value: unknown, min: number, max: number, fallback: number): number => {
	if (value === null || value === undefined || value === '') return fallback;
	const num = Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.max(min, Math.min(max, Math.round(num)));
};

// sanitizeFrostedGlassParams 把任意对象收敛为完整参数，缺省项回退到默认值。
export const sanitizeFrostedGlassParams = (raw: unknown): FrostedGlassParams => {
	const data = raw && typeof raw === 'object' ? raw as Partial<FrostedGlassParams> : {};
	return {
		frost: clampParam(data.frost, 0, 100, DEFAULT_FROSTED_GLASS_PARAMS.frost),
		blur: clampParam(data.blur, 6, 44, DEFAULT_FROSTED_GLASS_PARAMS.blur),
		grain: clampParam(data.grain, 0, 100, DEFAULT_FROSTED_GLASS_PARAMS.grain),
		density: clampParam(data.density, 0, 100, DEFAULT_FROSTED_GLASS_PARAMS.density),
	};
};

// readFrostedGlassParams 读取已保存的磨砂参数；存储不可用或内容损坏时回退默认值。
export const readFrostedGlassParams = (): FrostedGlassParams => {
	try {
		const stored = window.localStorage.getItem(frostedGlassParamsStorageKey);
		if (!stored) return DEFAULT_FROSTED_GLASS_PARAMS;
		return sanitizeFrostedGlassParams(JSON.parse(stored));
	} catch {
		return DEFAULT_FROSTED_GLASS_PARAMS;
	}
};

// writeFrostedGlassParams 保存磨砂参数；存储不可用时本次会话仍生效，只是不会跨会话记忆。
export const writeFrostedGlassParams = (params: FrostedGlassParams): void => {
	try {
		window.localStorage.setItem(frostedGlassParamsStorageKey, JSON.stringify(sanitizeFrostedGlassParams(params)));
	} catch {
		// 存储被禁用时继续使用内存状态。
	}
};

// frostedGlassCssVariables 把磨砂参数换算为供样式表消费的 CSS 变量，集中公式便于测试与首帧脚本复用。
export const frostedGlassCssVariables = (params: FrostedGlassParams): Record<string, string> => {
	const p = sanitizeFrostedGlassParams(params);
	// alpha 是乳白底色不透明度：默认雾化 55 对应 0.44，0 时接近全透，100 时接近实心。
	const alpha = 0.05 + p.frost * 0.0071;
	// grainSize 是主颗粒尺寸（px）：默认密度 60 对应 72px，密度越高颗粒越细密。
	const grainSize = 120 - p.density * 0.8;
	// grainOpacity 是亮颗粒强度：默认 65 对应 0.66，0 时几乎隐去。
	const grainOpacity = 0.1 + p.grain * 0.0086;
	// grainContrast 是亮颗粒对比：默认 65 对应 2.0。
	const grainContrast = 1 + p.grain * 0.0154;
	// softOpacity 是暗颗粒强度：默认 65 对应约 0.18，在浅色底上提供砂砾层次。
	const softOpacity = 0.02 + p.grain * 0.0025;
	// softContrast 是暗颗粒对比：默认 65 对应约 1.7。
	const softContrast = 0.9 + p.grain * 0.0123;
	return {
		'--fg-alpha': alpha.toFixed(3),
		'--fg-blur': `${p.blur}px`,
		'--fg-grain-size': `${grainSize.toFixed(0)}px`,
		'--fg-grain-opacity': grainOpacity.toFixed(2),
		'--fg-grain-contrast': grainContrast.toFixed(2),
		'--fg-grain-soft-opacity': softOpacity.toFixed(2),
		'--fg-grain-soft-contrast': softContrast.toFixed(2),
	};
};

// applyFrostedGlassParams 把参数写入 <html> 行内 CSS 变量，立即影响底栏磨砂玻璃样式。
export const applyFrostedGlassParams = (params: FrostedGlassParams): void => {
	if (typeof document === 'undefined') return;
	const vars = frostedGlassCssVariables(params);
	const style = document.documentElement.style;
	Object.entries(vars).forEach(/* entry 是变量名与取值。 */ ([name, value]) => style.setProperty(name, value));
};
