// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import {
	DEFAULT_LIQUID_GLASS_PARAMS, applyLiquidGlassParams, liquidGlassCssVariables, liquidGlassParamsStorageKey,
	readLiquidGlassParams, sanitizeLiquidGlassParams, writeLiquidGlassParams,
} from './liquidGlassParams';

describe('liquidGlassParams', /* 当前测试组验证液态玻璃参数的默认值、收敛、持久化与 CSS 变量换算。 */ () => {
	afterEach(/* 每个用例后清理存储与根元素行内变量，避免互相污染。 */ () => {
		window.localStorage.clear();
		['--lg-alpha', '--lg-blur', '--lg-saturate', '--lg-flow', '--lg-sheen'].forEach(/* name 是待清理的变量名。 */ name => {
			document.documentElement.style.removeProperty(name);
		});
	});

	test('默认参数保持旧版液态玻璃观感', /* 当前回调验证默认值换算出的变量与原硬编码一致。 */ () => {
		const vars = liquidGlassCssVariables(DEFAULT_LIQUID_GLASS_PARAMS);
		expect(vars['--lg-alpha']).toBe('0.125');
		expect(vars['--lg-blur']).toBe('10px');
		expect(vars['--lg-saturate']).toBe('185%');
		expect(vars['--lg-flow']).toBe('16.0s');
		expect(vars['--lg-sheen']).toBe('1.00');
	});

	test('非法值被收敛到合法区间', /* 当前回调覆盖越界、NaN 与缺失字段。 */ () => {
		expect(sanitizeLiquidGlassParams({ transparency: 999, blur: -5, speed: 'x', sheen: null })).toEqual({
			transparency: 100,
			blur: 0,
			speed: DEFAULT_LIQUID_GLASS_PARAMS.speed,
			sheen: DEFAULT_LIQUID_GLASS_PARAMS.sheen,
		});
		expect(sanitizeLiquidGlassParams(null)).toEqual(DEFAULT_LIQUID_GLASS_PARAMS);
	});

	test('写入后可读回并容忍损坏的存储内容', /* 当前回调验证持久化往返与 JSON 损坏回退。 */ () => {
		const custom = { transparency: 90, blur: 18, speed: 20, sheen: 40 };
		writeLiquidGlassParams(custom);
		expect(readLiquidGlassParams()).toEqual(custom);
		window.localStorage.setItem(liquidGlassParamsStorageKey, '{broken');
		expect(readLiquidGlassParams()).toEqual(DEFAULT_LIQUID_GLASS_PARAMS);
	});

	test('应用参数会写入根元素行内 CSS 变量', /* 当前回调验证滑块调整能直接驱动样式表。 */ () => {
		applyLiquidGlassParams({ transparency: 100, blur: 0, speed: 100, sheen: 0 });
		const style = document.documentElement.style;
		expect(style.getPropertyValue('--lg-alpha')).toBe('0.020');
		expect(style.getPropertyValue('--lg-blur')).toBe('0px');
		expect(style.getPropertyValue('--lg-saturate')).toBe('220%');
		expect(style.getPropertyValue('--lg-flow')).toBe('4.0s');
		expect(style.getPropertyValue('--lg-sheen')).toBe('0.20');
	});
});
