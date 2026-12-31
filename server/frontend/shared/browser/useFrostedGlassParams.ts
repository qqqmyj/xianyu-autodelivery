import { useCallback, useEffect, useState } from 'react';
import {
	applyFrostedGlassParams, readFrostedGlassParams, sanitizeFrostedGlassParams, writeFrostedGlassParams,
	type FrostedGlassParams,
} from './frostedGlassParams';

// UseFrostedGlassParamsResult 描述磨砂玻璃参数 Hook 暴露给界面板的状态与操作。
export interface UseFrostedGlassParamsResult {
	/** params 是磨砂玻璃当前四项参数。 */ params: FrostedGlassParams;
	/** updateParams 合并更新磨砂参数、写入独立存储并立即应用。 */ updateParams: (patch: Partial<FrostedGlassParams>) => void;
}

// useFrostedGlassParams 独立管理磨砂玻璃参数，与液态玻璃参数互不影响。
export const useFrostedGlassParams = (): UseFrostedGlassParamsResult => {
	// params 是磨砂参数，初始值来自本地存储。
	const [params, setParams] = useState<FrostedGlassParams>(readFrostedGlassParams);

	useEffect(/* 当前副作用把磨砂参数写入根元素 CSS 变量，实时影响磨砂底栏外观。 */ () => {
		applyFrostedGlassParams(params);
	}, [params]);

	// updateParams 合并更新参数：同步状态、持久化并立刻应用，拖动滑块时无需等待重渲染。
	const updateParams = useCallback(/* 当前回调接受需要覆盖的磨砂参数片段。 */ (patch: Partial<FrostedGlassParams>): void => {
		setParams(/* current 是更新前的完整参数。 */ current => {
			// next 是合并并收敛到合法区间后的新参数。
			const next = sanitizeFrostedGlassParams({ ...current, ...patch });
			writeFrostedGlassParams(next);
			applyFrostedGlassParams(next);
			return next;
		});
	}, []);

	return { params, updateParams };
};
