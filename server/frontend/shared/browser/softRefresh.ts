import { useEffect, useRef } from 'react';

/** SOFT_REFRESH_EVENT 是原生「刷新」按钮派发到网页的软刷新事件名。 */
export const SOFT_REFRESH_EVENT = 'xianyu:soft-refresh';

/**
 * useSoftRefresh 订阅原生发出的软刷新事件。
 * 与整页重载不同，页面只重新请求数据，不销毁组件、不重置筛选与滚动位置。
 */
export const useSoftRefresh = (handler: () => void | Promise<void>): void => {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const listener = (): void => {
      void handlerRef.current();
    };
    window.addEventListener(SOFT_REFRESH_EVENT, listener);
    return () => window.removeEventListener(SOFT_REFRESH_EVENT, listener);
  }, []);
};
