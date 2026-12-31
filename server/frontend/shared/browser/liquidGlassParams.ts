// liquidGlassParamsStorageKey 是液态玻璃参数的本机存储键；仅保存 0~100 的数值，不含敏感信息。
export const liquidGlassParamsStorageKey = 'xiaohuangyu.liquid-glass.params.v1';

// LiquidGlassParams 是液态玻璃的四项可调参数：通透度、模糊、流动速度、光泽强度。
export interface LiquidGlassParams {
	/** transparency 通透度 0~100，越大底色越淡、越能透出背后内容。 */
	transparency: number;
	/** blur 背景模糊半径（px），0~24。 */
	blur: number;
	/** speed 表面流光速度 0~100，越大流动越快。 */
	speed: number;
	/** sheen 高光与流动光泽强度 0~100。 */
	sheen: number;
}

// DEFAULT_LIQUID_GLASS_PARAMS 对应旧版液态玻璃的视觉参数，首次打开保持原有观感。
export const DEFAULT_LIQUID_GLASS_PARAMS: LiquidGlassParams = {
	transparency: 65,
	blur: 10,
	speed: 50,
	sheen: 65,
};

// clampParam 把任意输入收敛到合法整数区间，避免被篡改的存储值破坏样式。
const clampParam = (value: unknown, min: number, max: number, fallback: number): number => {
	if (value === null || value === undefined || value === '') return fallback;
	const num = Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.max(min, Math.min(max, Math.round(num)));
};

// sanitizeLiquidGlassParams 把任意对象收敛为完整参数，缺省项回退到默认值。
export const sanitizeLiquidGlassParams = (raw: unknown): LiquidGlassParams => {
	const data = raw && typeof raw === 'object' ? raw as Partial<LiquidGlassParams> : {};
	return {
		transparency: clampParam(data.transparency, 0, 100, DEFAULT_LIQUID_GLASS_PARAMS.transparency),
		blur: clampParam(data.blur, 0, 24, DEFAULT_LIQUID_GLASS_PARAMS.blur),
		speed: clampParam(data.speed, 0, 100, DEFAULT_LIQUID_GLASS_PARAMS.speed),
		sheen: clampParam(data.sheen, 0, 100, DEFAULT_LIQUID_GLASS_PARAMS.sheen),
	};
};

// readLiquidGlassParams 读取已保存的参数；存储不可用或内容损坏时回退默认值。
export const readLiquidGlassParams = (): LiquidGlassParams => {
	try {
		const stored = window.localStorage.getItem(liquidGlassParamsStorageKey);
		if (!stored) return DEFAULT_LIQUID_GLASS_PARAMS;
		return sanitizeLiquidGlassParams(JSON.parse(stored));
	} catch {
		return DEFAULT_LIQUID_GLASS_PARAMS;
	}
};

// writeLiquidGlassParams 保存参数；存储不可用时本次会话仍生效，只是不会跨会话记忆。
export const writeLiquidGlassParams = (params: LiquidGlassParams): void => {
	try {
		window.localStorage.setItem(liquidGlassParamsStorageKey, JSON.stringify(sanitizeLiquidGlassParams(params)));
	} catch {
		// 存储被禁用时继续使用内存状态。
	}
};

// liquidGlassCssVariables 把参数换算为供样式表消费的 CSS 变量，集中公式便于测试与首帧脚本复用。
export const liquidGlassCssVariables = (params: LiquidGlassParams): Record<string, string> => {
	const p = sanitizeLiquidGlassParams(params);
	// alpha 是玻璃底色不透明度：通透度 100 时仅保留 2% 底色，0 时接近实心。
	const alpha = 0.02 + (100 - p.transparency) * 0.003;
	// saturation 是背景饱和度增强：通透度越高，玻璃越清亮。
	const saturation = 120 + p.transparency;
	// duration 是流光周期（秒）：默认 50 对应 16s，0 时 28s 缓慢流动，100 时 4s。
	const duration = 28 - p.speed * 0.24;
	// sheen 是光泽倍率：默认 65 对应 1.0 倍，强度 0 时压到 0.2，100 时约 1.43 倍。
	const sheen = 0.2 + p.sheen * 0.0123;
	return {
		'--lg-alpha': alpha.toFixed(3),
		'--lg-blur': `${p.blur}px`,
		'--lg-saturate': `${saturation}%`,
		'--lg-flow': `${duration.toFixed(1)}s`,
		'--lg-sheen': sheen.toFixed(2),
	};
};

// applyLiquidGlassParams 把参数写入 <html> 行内 CSS 变量，立即影响底栏液态玻璃样式。
export const applyLiquidGlassParams = (params: LiquidGlassParams): void => {
	if (typeof document === 'undefined') return;
	const vars = liquidGlassCssVariables(params);
	const style = document.documentElement.style;
	Object.entries(vars).forEach(/* entry 是变量名与取值。 */ ([name, value]) => style.setProperty(name, value));
};
