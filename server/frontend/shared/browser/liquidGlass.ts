// liquidGlassStorageKey 是浏览器本地保存底栏玻璃模式的存储键；只保存 liquid/frosted/plain 枚举值，不含敏感信息。
export const liquidGlassStorageKey = 'xiaohuangyu.liquid-glass.v1';

// LiquidGlassMode 是底栏玻璃模式：liquid 液态玻璃（折射亮边与流动柔光）、frosted 磨砂玻璃（乳白雾面与细颗粒）、plain 朴素透明玻璃。
export type LiquidGlassMode = 'liquid' | 'frosted' | 'plain';

// isLiquidGlassMode 判断任意存储值是否为合法模式，避免被篡改的本地值污染页面状态。
export const isLiquidGlassMode = (value: unknown): value is LiquidGlassMode =>
	value === 'liquid' || value === 'frosted' || value === 'plain';

// readLiquidGlassMode 读取已保存的玻璃模式；首次打开或存储不可用时默认液态玻璃。
export const readLiquidGlassMode = (): LiquidGlassMode => {
	try {
		// stored 是本地存储中的原始字符串，可能为空或被外部修改。
		const stored = window.localStorage.getItem(liquidGlassStorageKey);
		return isLiquidGlassMode(stored) ? stored : 'liquid';
	} catch {
		return 'liquid';
	}
};

// writeLiquidGlassMode 保存玻璃模式；加固浏览器可能禁用存储，此时仅内存状态生效。
export const writeLiquidGlassMode = (mode: LiquidGlassMode): void => {
	try {
		window.localStorage.setItem(liquidGlassStorageKey, mode);
	} catch {
		// 存储不可用时本次会话内的切换依然有效，只是不会跨会话记忆。
	}
};

// nextLiquidGlassMode 返回点击“液态玻璃”开关后的模式：已开启则关闭，否则切到液态并关掉磨砂。
export const nextLiquidGlassMode = (mode: LiquidGlassMode): LiquidGlassMode => (mode === 'liquid' ? 'plain' : 'liquid');

// nextFrostedGlassMode 返回点击“磨砂玻璃”开关后的模式：已开启则关闭，否则切到磨砂并关掉液态。
export const nextFrostedGlassMode = (mode: LiquidGlassMode): LiquidGlassMode => (mode === 'frosted' ? 'plain' : 'frosted');

// applyLiquidGlassMode 把模式写到 <html data-liquid-glass>，由 index.css 切换底栏玻璃形态。
export const applyLiquidGlassMode = (mode: LiquidGlassMode): void => {
	document.documentElement.dataset.liquidGlass = mode;
};
