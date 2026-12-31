// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { liquidGlassStorageKey } from './liquidGlass';
import { useLiquidGlass } from './useLiquidGlass';

describe('useLiquidGlass', /* 当前测试组验证液态玻璃开关 Hook 的状态同步与持久化。 */ () => {
	afterEach(/* 清理存储与 DOM 属性。 */ () => {
		window.localStorage.clear();
		delete document.documentElement.dataset.liquidGlass;
	});

	test('默认液态玻璃并同步到 html', /* 当前回调验证首次渲染的默认态。 */ () => {
		// result 持有 Hook 的最新返回值。
		const { result } = renderHook(/* 当前回调渲染被测 Hook。 */ () => useLiquidGlass());
		expect(result.current.mode).toBe('liquid');
		expect(document.documentElement.dataset.liquidGlass).toBe('liquid');
	});

	test('切换后写入存储并在再次挂载时恢复', /* 当前回调验证持久化往返。 */ () => {
		// first 是首次挂载的 Hook 结果。
		const first = renderHook(/* 当前回调渲染被测 Hook。 */ () => useLiquidGlass());
		act(/* 关闭液态玻璃。 */ () => first.result.current.toggle());
		expect(first.result.current.mode).toBe('plain');
		expect(document.documentElement.dataset.liquidGlass).toBe('plain');
		expect(window.localStorage.getItem(liquidGlassStorageKey)).toBe('plain');
		first.unmount();

		delete document.documentElement.dataset.liquidGlass;
		// second 是重新挂载的 Hook 结果。
		const second = renderHook(/* 当前回调渲染被测 Hook。 */ () => useLiquidGlass());
		expect(second.result.current.mode).toBe('plain');
		expect(document.documentElement.dataset.liquidGlass).toBe('plain');
	});

	test('磨砂开关与液态玻璃互斥并持久化', /* 当前回调验证两个开关不会同时开启。 */ () => {
		// result 持有 Hook 的最新返回值。
		const { result } = renderHook(/* 当前回调渲染被测 Hook。 */ () => useLiquidGlass());
		act(/* 开启磨砂玻璃。 */ () => result.current.toggleFrosted());
		expect(result.current.mode).toBe('frosted');
		expect(document.documentElement.dataset.liquidGlass).toBe('frosted');
		expect(window.localStorage.getItem(liquidGlassStorageKey)).toBe('frosted');

		act(/* 再点液态玻璃应把磨砂关掉。 */ () => result.current.toggle());
		expect(result.current.mode).toBe('liquid');
		expect(document.documentElement.dataset.liquidGlass).toBe('liquid');
	});
});
