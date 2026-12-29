import React, { useEffect, useState } from 'react';
import { ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  DEFAULT_WALLPAPER_CONFIG, clearWallpaperImage, onWallpaperPicked,
  pickWallpaperImage, readWallpaperConfig, saveWallpaperConfig,
} from '../../shared/browser/wallpaper';
import type { WallpaperConfig } from '../../shared/browser/wallpaper';

/** WallpaperDialogProps 描述壁纸设置弹窗的关闭回调。 */
export interface WallpaperDialogProps {
  /** onClose 在用户点完成、遮罩或 Escape 时收起弹窗。 */
  onClose: () => void;
}

/** fitOptions 是壁纸填充方式的可选值及中文标签。 */
const fitOptions: Array<{ value: WallpaperConfig['fit']; label: string }> = [
  { value: 'cover', label: '覆盖' },
  { value: 'contain', label: '适应' },
  { value: 'tile', label: '平铺' },
];

/** scopeOptions 是壁纸生效外观的可选值及中文标签。 */
const scopeOptions: Array<{ value: WallpaperConfig['scope']; label: string }> = [
  { value: 'both', label: '浅色 + 深色' },
  { value: 'light', label: '仅浅色' },
  { value: 'dark', label: '仅深色' },
];

/** WallpaperSlider 渲染一个带数值标签的实时滑块。 */
interface WallpaperSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  hint: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** WallpaperSlider 是壁纸参数滑块组件，样式与移动端设置弹窗保持一致。 */
const WallpaperSlider: React.FC<WallpaperSliderProps> = ({
  label, value, min, max, unit, hint, disabled, onChange,
}) => (
  <label className={`block ${disabled ? 'opacity-50' : ''}`}>
    <span className="flex items-center justify-between text-xs font-medium text-ink">
      <span>{label}</span>
      <span className="font-mono text-[11px] text-muted">{value}{unit}</span>
    </span>
    <input
      className="mt-1.5 h-2 w-full cursor-pointer"
      disabled={disabled}
      max={max}
      min={min}
      onChange={/* sliderChange 把滑块值回传给父组件并实时应用。 */ event => onChange(Number(event.target.value))}
      style={{ accentColor: 'rgb(var(--color-brand))' }}
      type="range"
      value={value}
    />
    <span className="mt-0.5 block text-[10px] text-muted">{hint}</span>
  </label>
);

/** WallpaperDialog 提供上传壁纸、透明度/模糊/暗化/卡片通透度等实时调节。 */
const WallpaperDialog: React.FC<WallpaperDialogProps> = ({ onClose }) => {
  /** config 保存当前壁纸参数，初始值来自原生持久化配置。 */
  const [config, setConfig] = useState<WallpaperConfig>(() => readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
  /** notice 保存选图失败或移除成功等轻量提示。 */
  const [notice, setNotice] = useState('');
  /** previewBroken 在图片尚未生成或加载失败时隐藏缩略图。 */
  const [previewBroken, setPreviewBroken] = useState(false);

  useEffect(/* effect 监听原生选图完成回调并同步最新配置。 */ () => {
    const off = onWallpaperPicked(() => {
      setConfig(readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
      setPreviewBroken(false);
    });
    return /* cleanup 解除原生回调，避免弹窗关闭后继续更新状态。 */ () => off();
  }, []);

  useEffect(/* effect 在弹窗展开时监听 Escape 按键以关闭弹窗。 */ () => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return /* cleanup 移除全局按键监听。 */ () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  /** update 合并部分参数并立即写入原生，实现实时预览。 */
  const update = (patch: Partial<WallpaperConfig>): void => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveWallpaperConfig(next);
  };

  /** handlePick 调起系统相册；原生不可用时给出提示。 */
  const handlePick = (): void => {
    setNotice('');
    if (!pickWallpaperImage()) setNotice('当前环境不支持上传壁纸，请在独立 App 内使用');
  };

  /** handleClear 移除壁纸图片并关闭开关。 */
  const handleClear = (): void => {
    clearWallpaperImage();
    setConfig(readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
    setPreviewBroken(true);
    setNotice('已移除壁纸，参数已保留，下次上传可继续沿用');
  };

  /** handleReset 只恢复默认调节参数，不删除已上传的图片。 */
  const handleReset = (): void => {
    const next = { ...DEFAULT_WALLPAPER_CONFIG, hasImage: config.hasImage, version: config.version };
    setConfig(next);
    saveWallpaperConfig(next);
    setNotice('参数已恢复默认');
  };

  const usable = config.hasImage;
  const showPreview = usable && !previewBroken;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="wallpaper-dialog-title">
      <div className="absolute inset-0 bg-black/45" aria-hidden="true" onClick={onClose} />
      <div className="relative max-h-[86vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="wallpaper-dialog-title" className="text-base font-bold text-ink">自定义壁纸</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              上传相册图片作为后台壁纸，可实时调节透明度、模糊与卡片通透度；图片随一键备份一起保存。
            </p>
          </div>
          <button
            aria-label="关闭壁纸设置"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-subtle hover:text-ink"
            onClick={onClose}
            type="button"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-surface-subtle p-3">
          <button
            className="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-canvas text-muted"
            onClick={handlePick}
            type="button"
            title="点击更换图片"
          >
            {showPreview ? (
              <img
                alt="当前壁纸预览"
                className="h-full w-full object-cover"
                onError={/* previewError 图片加载失败时回退到占位图标。 */ () => setPreviewBroken(true)}
                src={`/wallpaper?v=${config.version}`}
              />
            ) : (
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-ink">{usable ? '已上传壁纸' : '尚未上传图片'}</div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-muted">
              {usable ? '点缩略图可从相册重新选择' : '图片仅保存在本机，不会上传网络'}
            </div>
            <button
              className="mt-2 inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-brand px-3 text-xs font-bold text-white"
              onClick={handlePick}
              type="button"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              {usable ? '更换图片' : '上传图片'}
            </button>
          </div>
        </div>

        <label className="mt-3 flex cursor-pointer items-center justify-between rounded-xl bg-surface-subtle px-3 py-2.5">
          <span className="text-xs font-semibold text-ink">启用壁纸</span>
          <input
            checked={config.enabled && usable}
            className="h-4 w-4"
            disabled={!usable}
            onChange={/* toggleEnabled 切换壁纸显示开关。 */ event => update({ enabled: event.target.checked })}
            style={{ accentColor: 'rgb(var(--color-brand))' }}
            type="checkbox"
          />
        </label>

        <div className="mt-4 space-y-3">
          <WallpaperSlider
            disabled={!usable}
            hint="壁纸图片本身的显示浓度，越高越明显"
            label="壁纸浓度"
            max={100}
            min={0}
            onChange={/* opacityChange 实时调整壁纸浓度。 */ value => update({ opacity: value })}
            unit="%"
            value={config.opacity}
          />
          <WallpaperSlider
            disabled={!usable}
            hint="适当模糊能让背景更柔和、文字更清晰"
            label="背景模糊"
            max={20}
            min={0}
            onChange={/* blurChange 实时调整背景模糊半径。 */ value => update({ blur: value })}
            unit=" px"
            value={config.blur}
          />
          <WallpaperSlider
            disabled={!usable}
            hint="给壁纸叠加暗色遮罩，浅色壁纸建议 20% 以上"
            label="暗化遮罩"
            max={70}
            min={0}
            onChange={/* dimChange 实时调整暗化强度。 */ value => update({ dim: value })}
            unit="%"
            value={config.dim}
          />
          <WallpaperSlider
            disabled={!usable}
            hint="数值越大，白色账号卡片、统计块和输入框透出的壁纸越多；文字看不清时调小"
            label="卡片透明度"
            max={85}
            min={0}
            onChange={/* cardTransparencyChange 实时调整卡片透明度（与原生 cardAlpha 反向映射）。 */ value => update({ cardAlpha: 100 - value })}
            unit="%"
            value={100 - config.cardAlpha}
          />
        </div>

        <div className="mt-4">
          <div className="text-xs font-medium text-ink">填充方式</div>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {fitOptions.map(option => (
              <button
                className={`min-h-[36px] rounded-xl text-xs font-semibold transition-colors ${config.fit === option.value ? 'bg-brand/10 text-brand' : 'bg-surface-subtle text-ink'}`}
                disabled={!usable}
                key={option.value}
                onClick={/* fitClick 切换图片填充方式。 */ () => update({ fit: option.value })}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3">
          <div className="text-xs font-medium text-ink">生效外观</div>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {scopeOptions.map(option => (
              <button
                className={`min-h-[36px] rounded-xl text-[11px] font-semibold transition-colors ${config.scope === option.value ? 'bg-brand/10 text-brand' : 'bg-surface-subtle text-ink'}`}
                disabled={!usable}
                key={option.value}
                onClick={/* scopeClick 切换壁纸生效的深浅外观。 */ () => update({ scope: option.value })}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {notice ? <p className="mt-3 text-[11px] text-muted" role="status">{notice}</p> : null}

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
          <div className="flex items-center gap-1">
            <button
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2 text-[11px] font-medium text-muted hover:text-ink"
              disabled={!usable}
              onClick={handleReset}
              type="button"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              默认参数
            </button>
            <button
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2 text-[11px] font-medium text-danger-600 hover:opacity-80"
              disabled={!usable}
              onClick={handleClear}
              type="button"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              移除
            </button>
          </div>
          <button
            className="min-h-[38px] rounded-xl bg-brand px-5 text-sm font-bold text-white"
            onClick={onClose}
            type="button"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};

export default WallpaperDialog;
