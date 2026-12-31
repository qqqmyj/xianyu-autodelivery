// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	applyLiquidGlassMode, isLiquidGlassMode, liquidGlassStorageKey, nextFrostedGlassMode, nextLiquidGlassMode,
	readLiquidGlassMode, writeLiquidGlassMode,
} from './liquidGlass';

describe('liquidGlass', /* 当前测试组验证底栏玻璃模式的存储、校验与切换。 */ () => {
	afterEach(/* 每个用例后恢复存储与 DOM 状态，避免用例互相污染。 */ () => {
		window.localStorage.clear();
		delete document.documentElement.dataset.liquidGlass;
		vi.restoreAllMocks();
	});

	test('未保存或保存了非法值时默认液态玻璃', /* 当前回调覆盖空值与被篡改的存储值。 */ () => {
		expect(readLiquidGlassMode()).toBe('liquid');
		window.localStorage.setItem(liquidGlassStorageKey, 'neon');
		expect(readLiquidGlassMode()).toBe('liquid');
	});

	test('写入后可读回三种合法模式', /* 当前回调验证持久化往返。 */ () => {
		for (const mode /* mode 是待往返验证的合法模式。 */ of ['liquid', 'frosted', 'plain'] as const) {
			writeLiquidGlassMode(mode);
			expect(readLiquidGlassMode()).toBe(mode);
		}
	});

	test('存储读写抛错时降级而不是崩溃', /* 当前回调模拟加固浏览器禁用存储。 */ () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(/* 模拟读取被拒绝。 */ () => { throw new Error('denied'); });
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(/* 模拟写入被拒绝。 */ () => { throw new Error('denied'); });
		expect(readLiquidGlassMode()).toBe('liquid');
		expect(/* 当前回调在存储被拒绝时执行一次写入。 */ () => writeLiquidGlassMode('plain')).not.toThrow();
	});

	test('液态开关在液态与关闭之间往返，并可从磨砂切回液态', /* 当前回调验证互斥切换。 */ () => {
		expect(nextLiquidGlassMode('liquid')).toBe('plain');
		expect(nextLiquidGlassMode('plain')).toBe('liquid');
		expect(nextLiquidGlassMode('frosted')).toBe('liquid');
	});

	test('磨砂开关在磨砂与关闭之间往返，并可从液态切到磨砂', /* 当前回调验证磨砂开关与液态互斥。 */ () => {
		expect(nextFrostedGlassMode('frosted')).toBe('plain');
		expect(nextFrostedGlassMode('plain')).toBe('frosted');
		expect(nextFrostedGlassMode('liquid')).toBe('frosted');
	});

	test('isLiquidGlassMode 只接受三个枚举值', /* 当前回调覆盖类型守卫。 */ () => {
		expect(isLiquidGlassMode('liquid')).toBe(true);
		expect(isLiquidGlassMode('frosted')).toBe(true);
		expect(isLiquidGlassMode('plain')).toBe(true);
		expect(isLiquidGlassMode('off')).toBe(false);
		expect(isLiquidGlassMode(null)).toBe(false);
	});

	test('applyLiquidGlassMode 写入 html 的 data-liquid-glass', /* 当前回调验证样式开关属性。 */ () => {
		applyLiquidGlassMode('plain');
		expect(document.documentElement.dataset.liquidGlass).toBe('plain');
		applyLiquidGlassMode('liquid');
		expect(document.documentElement.dataset.liquidGlass).toBe('liquid');
	});
});
