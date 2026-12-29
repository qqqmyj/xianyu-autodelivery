// 全局轻提示：在任意页面显示短时反馈，不依赖组件树，刷新类操作按下与完成都能立即告知用户。

/** 轻提示类型，用于控制底色语义。 */
export type ToastType = 'info' | 'success' | 'error';

/** 当前显示的轻提示节点，复用同一节点避免连续点击堆叠。 */
let toastNode: HTMLDivElement | null = null;

/** 当前轻提示的自动消失计时器句柄。 */
let hideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 显示一条全局轻提示。
 * @param message 提示正文。
 * @param type 提示类型，默认普通信息。
 * @param duration 显示时长（毫秒）。
 */
export const showToast = (message: string, type: ToastType = 'info', duration = 1700): void => {
  if (typeof document === 'undefined') return;
  // 懒创建提示节点并挂到 body，保证覆盖弹窗与底部导航。
  if (!toastNode || !toastNode.isConnected) {
    toastNode = document.createElement('div');
    toastNode.className = 'xhy-toast';
    toastNode.setAttribute('role', 'status');
    toastNode.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastNode);
  }
  // 取消上一轮定时，连续刷新时直接替换为最新提示。
  if (hideTimer !== null) clearTimeout(hideTimer);
  toastNode.textContent = message;
  toastNode.dataset.type = type;
  toastNode.classList.add('show');
  hideTimer = setTimeout(() => {
    toastNode?.classList.remove('show');
    hideTimer = null;
  }, duration);
};
