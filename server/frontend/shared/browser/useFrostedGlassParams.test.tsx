// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { DEFAULT_FROSTED_GLASS_PARAMS, frostedGlassParamsStorageKey } from './frostedGlassParams';
import { useFrostedGlassParams } from './useFrostedGlassParams';

describe('useFrostedGlassParams', /* 当前测试组验证磨砂玻璃参数 Hook 的状态同步、独立持久化与 CSS 变量写入。 */ () => {
	afterEach(/* 清理存储与根元素变量。 */ () => {
		window.localStorage.clear();
		['--fg-alpha', '--fg-blur', '--fg-grain-size', '--fg-grain-opacity', '--fg-grain-contrast',
			'--fg-grain-soft-opacity', '--fg-grain-soft-contrast'].forEach(/* name 是待清理的变量名。 */ name => {
			document.documentElement.style.removeProperty(name);
		});
	});

	test('默认使用磨砂默认参数并写入根元素变量', /* 当前回调验证首次渲染的默认态。 */ () => {
		const { result } = renderHook(/* 当前回调渲染被测 Hook。 */ () => useFrostedGlassParams());
		expect(result.current.params).toEqual(DEFAULT_FROSTED_GLASS_PARAMS);
		expect(document.documentElement.style.getPropertyValue('--fg-alpha')).toBe('0.441');
		expect(document.documentElement.style.getPropertyValue('--fg-grain-size')).toBe('72px');
	});

	test('更新后写入独立存储、立即生效并在重新挂载时恢复', /* 当前回调验证磨砂参数持久化往返。 */ () => {
		const first = renderHook(/* 当前回调渲染被测 Hook。 */ () => useFrostedGlassParams());
		act(/* 提高雾化并降低颗粒密度。 */ () => first.result.current.updateParams({ frost: 80, density: 20 }));
		expect(first.result.current.params.frost).toBe(80);
		expect(document.documentElement.style.getPropertyValue('--fg-alpha')).toBe('0.618');
		expect(document.documentElement.style.getPropertyValue('--fg-grain-size')).toBe('104px');
		expect(window.localStorage.getItem(frostedGlassParamsStorageKey)).toContain('"frost":80');
		first.unmount();

		const second = renderHook(/* 重新挂载后读取已保存参数。 */ () => useFrostedGlassParams());
		expect(second.result.current.params.frost).toBe(80);
		expect(second.result.current.params.density).toBe(20);
		expect(second.result.current.params.blur).toBe(DEFAULT_FROSTED_GLASS_PARAMS.blur);
	});
});
