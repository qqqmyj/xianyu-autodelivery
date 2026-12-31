import React from 'react';
import { Monitor, Moon, Sun, SunMoon } from 'lucide-react';
import type { ThemePreference } from '../browser/themePreference';

// themeLabels 是各偏好对应的中文名称，用于按钮文字、提示与读屏。
const themeLabels: Record<ThemePreference, string> = { system: '跟随系统', light: '浅色模式', dark: '深色模式', wallpaper: '跟随壁纸' };
// themeIcons 是各偏好对应的 lucide 图标。
const themeIcons = { system: Monitor, light: Sun, dark: Moon, wallpaper: SunMoon } as const;

// ThemeToggleProps 描述主题切换按钮的状态与展示形态。
interface ThemeToggleProps {
  /** preference 是当前主题偏好。 */ preference: ThemePreference;
  /** onCycle 在点击时循环切换到下一个偏好。 */ onCycle: () => void;
  /** compact 为 true 时只显示图标（侧边栏折叠态）。 */ compact?: boolean;
  /** className 允许调用方覆盖布局相关样式。 */ className?: string;
  /** iconClassName 提供时用它包裹图标，使分组列表中的图标底座与其他行对齐。 */ iconClassName?: string;
  /** labelClassName 允许调用方覆盖主题名称的排版样式。 */ labelClassName?: string;
}

// ThemeToggle 渲染一个循环切换主题的按钮，同时用于桌面侧边栏和移动端“更多”抽屉。
const ThemeToggle: React.FC<ThemeToggleProps> = ({
  preference,
  onCycle,
  compact = false,
  className = '',
  iconClassName = '',
  labelClassName = 'text-sm font-bold',
}) => {
  // Icon 是当前偏好对应的图标组件。
  const Icon = themeIcons[preference];
  // label 是当前偏好的中文名称。
  const label = themeLabels[preference];
  // iconSize 在有图标底座时用与分组列表一致的 18px 图标，否则保持独立按钮的 20px。
  const iconSize = iconClassName ? 'h-[18px] w-[18px]' : 'h-5 w-5';
  return (
    <button
      type="button"
      onClick={onCycle}
      title={`主题：${label}（点击切换）`}
      aria-label={`主题：${label}，点击切换`}
      className={className}
    >
      {iconClassName ? (
        <span className={iconClassName}>
          <Icon className={iconSize} strokeWidth={1.75} aria-hidden="true" />
        </span>
      ) : (
        <Icon className={iconSize} aria-hidden="true" />
      )}
      {!compact && <span className={labelClassName}>{label}</span>}
    </button>
  );
};

export default ThemeToggle;
