import { useCallback, useEffect, useState } from 'react';
import {
	WALLPAPER_THEME_EVENT, applyResolvedTheme, nextThemePreference, readThemePreference, resolvePreferenceTheme,
	writeThemePreference,
	type ThemePreference,
} from './themePreference';

// darkSchemeQuery 是系统深色配色的媒体查询。
const darkSchemeQuery = '(prefers-color-scheme: dark)';

// UseThemePreferenceResult 描述主题 Hook 暴露给界面的状态与操作。
export interface UseThemePreferenceResult {
	/** preference 是用户当前选择的主题偏好（含跟随系统与跟随壁纸）。 */ preference: ThemePreference;
	/** cyclePreference 在 跟随系统 → 浅色 → 深色 之间循环切换并持久化。 */ cyclePreference: () => void;
	/** selectPreference 直接选中某个主题偏好并持久化，供「显示」分段控件自由选择。 */ selectPreference: (preference: ThemePreference) => void;
}

// readSystemPrefersDark 读取系统当前是否偏好深色；不支持 matchMedia 的环境视为浅色。
const readSystemPrefersDark = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(darkSchemeQuery).matches;

// useThemePreference 持有主题偏好并把实际主题同步到 <html>；跟随系统时订阅系统配色，
// 跟随壁纸时订阅壁纸变更事件，卸载或切换偏好时解除订阅。
export const useThemePreference = (): UseThemePreferenceResult => {
	// preference 是用户偏好，初始值来自本地存储。
	const [preference, setPreference] = useState<ThemePreference>(readThemePreference);

	useEffect(/* 当前副作用把偏好同步到 <html>，并在自动模式下订阅系统配色与壁纸变化。 */ () => {
		// sync 按当前偏好重新解析实际主题并写到页面。
		const sync = (): void => applyResolvedTheme(resolvePreferenceTheme(preference, readSystemPrefersDark()));
		sync();
		if (preference !== 'system' && preference !== 'wallpaper') return undefined;
		/** cleanupFns 收集本轮副作用的解除函数，统一在清理阶段执行。 */
		const cleanupFns: Array<() => void> = [];
		if (typeof window.matchMedia === 'function') {
			// query 是系统深色配色的媒体查询对象，用于监听实时变化。
			const query = window.matchMedia(darkSchemeQuery);
			query.addEventListener('change', sync);
			cleanupFns.push(/* 当前清理函数解除系统配色监听。 */ () => query.removeEventListener('change', sync));
		}
		if (preference === 'wallpaper') {
			window.addEventListener(WALLPAPER_THEME_EVENT, sync);
			cleanupFns.push(/* 当前清理函数解除壁纸变更监听。 */ () => window.removeEventListener(WALLPAPER_THEME_EVENT, sync));
		}
		return /* cleanup 解除本轮自动模式监听，避免偏好切换或卸载后继续修改页面。 */ () => {
			cleanupFns.forEach(/* fn 是待执行的解除函数。 */ fn => fn());
		};
	}, [preference]);

	// cyclePreference 是点击事件处理：计算下一个偏好、写入存储并更新状态。
	const cyclePreference = useCallback((): void => {
		setPreference(/* current 是切换前的偏好，下一个值依赖它。 */ current => {
			// next 是循环后的新偏好。
			const next = nextThemePreference(current);
			writeThemePreference(next);
			return next;
		});
	}, []);

	// selectPreference 是分段控件的选择处理：直接写入目标偏好并更新状态。
	const selectPreference = useCallback(/* 当前回调接受分段控件选中的主题偏好。 */ (next: ThemePreference): void => {
		setPreference(/* 直接用用户选择的偏好覆盖当前状态。 */ () => {
			writeThemePreference(next);
			return next;
		});
	}, []);

	return { preference, cyclePreference, selectPreference };
};
