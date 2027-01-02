import React from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Archive, BatteryCharging, ChevronRight, CirclePause, HeartPulse, History, Info, KeyRound, LayoutDashboard,
  LayoutGrid, LockKeyhole, MessageSquareText, Moon, ReceiptText, RefreshCw, RotateCcw, ScrollText,
  ShieldCheck, Sparkles, Stethoscope, Timer,
} from 'lucide-react';
import type { NativeBackupState } from '../../shared/browser/nativeTools';

/** NativeToolItem 描述一个原生工具磁贴的标识、文案、图标与配色。 */
interface NativeToolItem {
  /** key 是传给原生桥的入口标识。 */
  key: string;
  /** label 是磁贴展示与读屏使用的中文名称。 */
  label: string;
  /** icon 是磁贴使用的 lucide 图标组件。 */
  icon: LucideIcon;
  /** tone 是图标底色与前景色的静态 Tailwind 类名。 */
  tone: string;
  /** dot 表示磁贴右上角是否展示红点（用于提示发现新版本）。 */
  dot?: boolean;
  /** hint 是磁贴底部的轻量状态说明。 */
  hint?: string;
}

/** commonToolItems 是「常用工具」分区的四个高频入口。 */
const commonToolItems: NativeToolItem[] = [
  { key: 'dashboard', label: '今日看板', icon: LayoutDashboard, tone: 'bg-brand/10 text-brand' },
  { key: 'orders', label: '发货明细', icon: ReceiptText, tone: 'bg-info-50 text-info-600' },
  { key: 'safety', label: '防坑自检', icon: ShieldCheck, tone: 'bg-accent-50 text-accent-600' },
  { key: 'pause', label: '紧急暂停', icon: CirclePause, tone: 'bg-danger-50 text-danger-600' },
];

/** backupToolItems 是「备份与恢复」分区的三个入口。 */
const backupToolItems: NativeToolItem[] = [
  { key: 'backup', label: '一键备份', icon: Archive, tone: 'bg-brand/10 text-brand' },
  { key: 'restore', label: '一键恢复', icon: RotateCcw, tone: 'bg-success-50 text-success-600' },
  { key: 'autobackup', label: '自动备份', icon: Timer, tone: 'bg-info-50 text-info-600' },
];

/** settingToolItems 是「设置与诊断」分区的十三个入口。 */
const settingToolItems: NativeToolItem[] = [
  { key: 'license', label: '授权与套餐', icon: KeyRound, tone: 'bg-amber-50 text-amber-600' },
  { key: 'hang', label: '挂机设置', icon: Moon, tone: 'bg-brand/10 text-brand' },
  { key: 'battery', label: '防杀后台', icon: BatteryCharging, tone: 'bg-warning-50 text-warning-600' },
  { key: 'splash', label: '开屏设置', icon: Sparkles, tone: 'bg-accent-50 text-accent-600' },
  { key: 'lock', label: '安全锁', icon: LockKeyhole, tone: 'bg-danger-50 text-danger-600' },
  { key: 'widget', label: '桌面小组件', icon: LayoutGrid, tone: 'bg-warning-50 text-warning-600' },
  { key: 'keepalive', label: '保活健康', icon: HeartPulse, tone: 'bg-success-50 text-success-600' },
  { key: 'phrases', label: '常用话术', icon: MessageSquareText, tone: 'bg-accent-50 text-accent-600' },
  { key: 'log', label: '服务日志', icon: ScrollText, tone: 'bg-info-50 text-info-600' },
  { key: 'diagnostics', label: '诊断包', icon: Stethoscope, tone: 'bg-success-50 text-success-600' },
  { key: 'update', label: '检测更新', icon: RefreshCw, tone: 'bg-success-50 text-success-600' },
  { key: 'changelog', label: '更新说明', icon: History, tone: 'bg-surface-muted text-slate-600' },
  { key: 'about', label: '关于', icon: Info, tone: 'bg-brand/10 text-brand' },
];

/** NativeToolsPanelProps 描述「更多」抽屉内原生工具分区的数据与回调。 */
export interface NativeToolsPanelProps {
  /** updateAvailable 是原生静默检查缓存的新版本号，为空表示暂无更新。 */
  updateAvailable: string;
  /** backupState 是自动备份的开关与周期状态，桥不可用时为 null。 */
  backupState: NativeBackupState | null;
  /** onOpen 由抽屉提供，按入口标识调用原生工具。 */
  onOpen: (key: string) => void;
}

/** NativeToolTile 渲染单个圆角磁贴：图标色块 + 中文标签 + 可选状态说明与红点。 */
const NativeToolTile: React.FC<{ item: NativeToolItem; onOpen: (key: string) => void }> = ({ item, onOpen }) => {
  /** Icon 是当前磁贴对应的 lucide 图标组件。 */
  const Icon = item.icon;
  return (
    <button
      type="button"
      aria-label={item.label}
      onClick={/* 用户点击磁贴时交给原生桥打开对应功能。 */ () => onOpen(item.key)}
      className="relative flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[14px] bg-surface-subtle px-1 py-2 text-center transition-colors active:bg-surface-muted"
    >
      <span className={`flex h-8 w-8 items-center justify-center rounded-[10px] ${item.tone}`}>
        <Icon className="h-[17px] w-[17px]" strokeWidth={1.85} aria-hidden="true" />
      </span>
      <span className="max-w-full truncate text-[11px] font-medium leading-none text-ink">{item.label}</span>
      {item.hint ? <span className="max-w-full truncate text-[10px] leading-none text-muted">{item.hint}</span> : null}
      {item.dot ? (
        <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-danger-500 ring-2 ring-surface" role="status" aria-label="有新版本" />
      ) : null}
    </button>
  );
};

/** NativeToolGroup 渲染磁贴分组内的一个分组说明与网格，放在同一张卡片中避免多层卡片堆叠。 */
const NativeToolGroup: React.FC<{
  caption: string;
  columns: 3 | 4;
  first?: boolean;
  items: NativeToolItem[];
  onOpen: (key: string) => void;
}> = ({ caption, columns, first = false, items, onOpen }) => (
  <div className={first ? '' : 'mt-2 border-t border-line/45 pt-2'}>
    <div className="px-1 pb-1.5 text-[11px] font-semibold tracking-[0.02em] text-muted">{caption}</div>
    <div className={columns === 3 ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-4 gap-1.5'}>
      {items.map(/* item 是当前分组内需要渲染的磁贴数据。 */ item => (
        <NativeToolTile key={item.key} item={item} onOpen={onOpen} />
      ))}
    </div>
  </div>
);

/** NativeToolsPanel 在「更多」抽屉内把原生工具、备份与设置收进同一张卡片并分组排列。 */
const NativeToolsPanel: React.FC<NativeToolsPanelProps> = ({ updateAvailable, backupState, onOpen }) => {
  /** backupHint 是自动备份磁贴底部展示的状态文案。 */
  const backupHint = backupState
    ? (backupState.enabled ? `每 ${backupState.days} 天 · 开` : '已关闭')
    : '';
  /** backupItems 为自动备份磁贴附加当前状态说明。 */
  const backupItems = backupToolItems.map(/* item 是备份分区的原始磁贴数据。 */ item => (
    item.key === 'autobackup' ? { ...item, hint: backupHint } : item
  ));
  /** settingItems 为检测更新磁贴附加新版本红点。 */
  const settingItems = settingToolItems.map(/* item 是设置分区的原始磁贴数据。 */ item => (
    item.key === 'update' && updateAvailable ? { ...item, dot: true } : item
  ));

  return (
    <div className="mt-5">
      <div className="flex items-center gap-2 px-2 pb-2">
        <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">原生工具</span>
        <span className="rounded-full bg-surface-subtle px-2 py-[3px] text-[10px] font-medium leading-none text-muted">独立版 App</span>
      </div>
      {updateAvailable ? (
        <button
          type="button"
          aria-label={`发现新版本 ${updateAvailable}`}
          onClick={/* 点击更新横幅打开原生更新检查弹窗。 */ () => onOpen('update')}
          className="mb-2.5 flex w-full items-center gap-3 rounded-[18px] border border-danger-200/70 bg-danger-50 px-3.5 py-3 text-left transition-colors active:bg-danger-100"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-danger-500 text-white">
            <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-danger-700">发现新版本 {updateAvailable}</span>
            <span className="mt-0.5 block text-[12px] text-danger-600">点击查看更新内容并下载</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-danger-500" aria-hidden="true" />
        </button>
      ) : null}
      <div className="ios-group p-2">
        <NativeToolGroup caption="快捷工具" columns={4} first items={commonToolItems} onOpen={onOpen} />
        <NativeToolGroup caption="备份与恢复" columns={3} items={backupItems} onOpen={onOpen} />
        <NativeToolGroup caption="设置与诊断" columns={4} items={settingItems} onOpen={onOpen} />
      </div>
    </div>
  );
};

export default NativeToolsPanel;
