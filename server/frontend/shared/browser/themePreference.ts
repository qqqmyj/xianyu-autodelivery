// themeStorageKey 是浏览器本地保存主题偏好的存储键；只保存 system/light/dark 三个枚举值，不含敏感信息。
export const themeStorageKey = 'xiaohuangyu.theme.v1';

// ThemePreference 是用户选择的主题偏好：跟随系统、固定浅色、固定深色或跟随壁纸明暗。
export type ThemePreference = 'system' | 'light' | 'dark' | 'wallpaper';

// WALLPAPER_THEME_EVENT 是自定义壁纸更换或参数变化后触发的同页事件，让「跟随壁纸」立即重新解析明暗。
export const WALLPAPER_THEME_EVENT = 'xiaohuangyu:wallpaper-theme-changed';

// ResolvedTheme 是真正应用到页面上的主题，由偏好与系统配色共同决定。
export type ResolvedTheme = 'light' | 'dark';

// themeCycleOrder 是点击切换按钮时的循环顺序：跟随系统 → 浅色 → 深色。
const themeCycleOrder: readonly ThemePreference[] = ['system', 'light', 'dark'];

// isThemePreference 判断任意存储值是否为合法偏好，避免被篡改的本地值污染页面状态。
export const isThemePreference = (value: unknown): value is ThemePreference =>
	value === 'system' || value === 'light' || value === 'dark' || value === 'wallpaper';

// readThemePreference 读取已保存的主题偏好；存储不可用或值非法时回退为跟随系统。
export const readThemePreference = (): ThemePreference => {
	try {
		// stored 是本地存储中的原始字符串，可能为空或被外部修改。
		const stored = window.localStorage.getItem(themeStorageKey);
		return isThemePreference(stored) ? stored : 'system';
	} catch {
		return 'system';
	}
};

// writeThemePreference 保存主题偏好；加固浏览器可能禁用存储，此时仅内存状态生效。
export const writeThemePreference = (preference: ThemePreference): void => {
	try {
		window.localStorage.setItem(themeStorageKey, preference);
	} catch {
		// 存储不可用时本次会话内的主题切换依然有效，只是不会跨会话记忆。
	}
};

// resolveTheme 把用户偏好和系统是否偏好深色合成为实际主题。
export const resolveTheme = (preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme => {
	if (preference === 'dark') return 'dark';
	if (preference === 'light') return 'light';
	return systemPrefersDark ? 'dark' : 'light';
};

// nextThemePreference 返回循环切换后的下一个偏好。
export const nextThemePreference = (current: ThemePreference): ThemePreference => {
	// index 是当前偏好在循环顺序中的位置。
	const index = themeCycleOrder.indexOf(current);
	return themeCycleOrder[(index + 1) % themeCycleOrder.length];
};

// NativeWallpaperThemeBridge 是原生侧读取壁纸明暗的桥接方法：1 深色、0 浅色、-1 无可用壁纸。
interface NativeWallpaperThemeBridge {
	/** wallpaperDark 根据当前自定义壁纸平均亮度给出建议外观，无壁纸时返回 -1。 */
	wallpaperDark?: () => number;
}

// readNativeWallpaperDark 读取原生壁纸明暗建议；桌面浏览器或没有壁纸时返回 null，由调用方回退到系统配色。
export const readNativeWallpaperDark = (): boolean | null => {
	if (typeof window === 'undefined') return null;
	const bridge = (window as unknown as { XianyuStatus?: NativeWallpaperThemeBridge }).XianyuStatus;
	if (!bridge || typeof bridge.wallpaperDark !== 'function') return null;
	try {
		const value = Number(bridge.wallpaperDark());
		if (value === 1) return true;
		if (value === 0) return false;
	} catch {
		// 原生桥调用失败时回退到系统配色，避免主题解析中断。
	}
	return null;
};

// NativeSystemDarkBridge 是原生侧当前是否深色的桥接方法，供无壁纸时兜底，避免部分机型 WebView 的 prefers-color-scheme 不跟随系统。
interface NativeSystemDarkBridge {
	/** isDarkTheme 返回原生按当前主题偏好与系统夜间设置解析出的深浅结果。 */
	isDarkTheme?: () => boolean;
}

// readNativeSystemDark 读取原生解析出的深浅结果；桌面浏览器或桥不存在时返回 null。
const readNativeSystemDark = (): boolean | null => {
	if (typeof window === 'undefined') return null;
	const bridge = (window as unknown as { XianyuStatus?: NativeSystemDarkBridge }).XianyuStatus;
	if (!bridge || typeof bridge.isDarkTheme !== 'function') return null;
	try {
		return Boolean(bridge.isDarkTheme());
	} catch {
		return null;
	}
};

// resolvePreferenceTheme 把任意偏好解析为实际主题：wallpaper 优先取壁纸明暗建议，无壁纸时先问原生系统深浅，再回退媒体查询。
export const resolvePreferenceTheme = (preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme => {
	if (preference === 'wallpaper') {
		const wallpaperDark = readNativeWallpaperDark();
		if (wallpaperDark !== null) return wallpaperDark ? 'dark' : 'light';
		const nativeDark = readNativeSystemDark();
		if (nativeDark !== null) return nativeDark ? 'dark' : 'light';
		return systemPrefersDark ? 'dark' : 'light';
	}
	return resolveTheme(preference, systemPrefersDark);
};

// applyResolvedTheme 把实际主题写到 <html data-theme>，由 index.css 的深色令牌覆盖生效。
export const applyResolvedTheme = (theme: ResolvedTheme): void => {
	document.documentElement.dataset.theme = theme;
};
