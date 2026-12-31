// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import {
	DEFAULT_FROSTED_GLASS_PARAMS, applyFrostedGlassParams, frostedGlassCssVariables, frostedGlassParamsStorageKey,
	readFrostedGlassParams, sanitizeFrostedGlassParams, writeFrostedGlassParams,
} from './frostedGlassParams';
import { liquidGlassParamsStorageKey, writeLiquidGlassParams } from './liquidGlassParams';

// fgVarNames 是磨砂参数会写入的全部 CSS 变量名，用于用例间清理。
const fgVarNames = [
	'--fg-alpha', '--fg-blur', '--fg-grain-size', '--fg-grain-opacity', '--fg-grain-contrast',
	'--fg-grain-soft-opacity', '--fg-grain-soft-contrast',
];

describe('frostedGlassParams', /* 当前测试组验证磨砂玻璃参数的默认值、收敛、独立持久化与 CSS 变量换算。 */ () => {
	afterEach(/* 每个用例后清理存储与根元素行内变量，避免互相污染。 */ () => {
		window.localStorage.clear();
		fgVarNames.forEach(/* name 是待清理的变量名。 */ name => {
			document.documentElement.style.removeProperty(name);
		});
	});

	test('默认参数保持上一版磨砂玻璃观感', /* 当前回调验证默认值换算出的变量与原硬编码一致。 */ () => {
		const vars = frostedGlassCssVariables(DEFAULT_FROSTED_GLASS_PARAMS);
		expect(vars['--fg-alpha']).toBe('0.441');
		expect(vars['--fg-blur']).toBe('38px');
		expect(vars['--fg-grain-size']).toBe('72px');
		expect(vars['--fg-grain-opacity']).toBe('0.66');
		expect(vars['--fg-grain-contrast']).toBe('2.00');
		expect(vars['--fg-grain-soft-opacity']).toBe('0.18');
		expect(vars['--fg-grain-soft-contrast']).toBe('1.70');
	});

	test('非法值被收敛到合法区间', /* 当前回调覆盖越界、NaN 与缺失字段。 */ () => {
		expect(sanitizeFrostedGlassParams({ frost: 999, blur: -5, grain: 'x', density: null })).toEqual({
			frost: 100,
			blur: 6,
			grain: DEFAULT_FROSTED_GLASS_PARAMS.grain,
			density: DEFAULT_FROSTED_GLASS_PARAMS.density,
		});
		expect(sanitizeFrostedGlassParams(null)).toEqual(DEFAULT_FROSTED_GLASS_PARAMS);
	});

	test('写入后可读回并容忍损坏的存储内容', /* 当前回调验证持久化往返与 JSON 损坏回退。 */ () => {
		const custom = { frost: 80, blur: 20, grain: 30, density: 90 };
		writeFrostedGlassParams(custom);
		expect(readFrostedGlassParams()).toEqual(custom);
		window.localStorage.setItem(frostedGlassParamsStorageKey, '{broken');
		expect(readFrostedGlassParams()).toEqual(DEFAULT_FROSTED_GLASS_PARAMS);
	});

	test('磨砂参数与液态参数使用独立存储键互不覆盖', /* 当前回调验证两种玻璃参数独立保存。 */ () => {
		writeLiquidGlassParams({ transparency: 90, blur: 18, speed: 20, sheen: 40 });
		writeFrostedGlassParams({ frost: 80, blur: 20, grain: 30, density: 90 });
		expect(window.localStorage.getItem(liquidGlassParamsStorageKey)).toContain('"transparency":90');
		expect(window.localStorage.getItem(frostedGlassParamsStorageKey)).toContain('"frost":80');
		expect(frostedGlassParamsStorageKey).not.toBe(liquidGlassParamsStorageKey);
	});

	test('应用参数会写入根元素行内 CSS 变量', /* 当前回调验证滑块调整能直接驱动样式表。 */ () => {
		applyFrostedGlassParams({ frost: 100, blur: 44, grain: 100, density: 100 });
		const style = document.documentElement.style;
		expect(style.getPropertyValue('--fg-alpha')).toBe('0.760');
		expect(style.getPropertyValue('--fg-blur')).toBe('44px');
		expect(style.getPropertyValue('--fg-grain-size')).toBe('40px');
		expect(style.getPropertyValue('--fg-grain-opacity')).toBe('0.96');
		expect(style.getPropertyValue('--fg-grain-contrast')).toBe('2.54');
		expect(style.getPropertyValue('--fg-grain-soft-opacity')).toBe('0.27');
		expect(style.getPropertyValue('--fg-grain-soft-contrast')).toBe('2.13');
	});
});
