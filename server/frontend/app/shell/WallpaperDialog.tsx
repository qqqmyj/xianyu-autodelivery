import React, { useEffect, useState } from 'react';
import { Film, ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  DEFAULT_WALLPAPER_CONFIG, clearWallpaperImage, onWallpaperPicked,
  pickWallpaperImage, pickWallpaperVideo, readWallpaperConfig,
  saveWallpaperConfig, switchWallpaperMedia,
} from '../../shared/browser/wallpaper';
import type { WallpaperConfig } from '../../shared/browser/wallpaper';
import { WALLPAPER_THEME_EVENT } from '../../shared/browser/themePreference';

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
    <span className="flex items-center justify-between text-xs font-bold text-ink">
      <span>{label}</span>
      <span className="font-mono text-[11px] font-medium text-muted">{value}{unit}</span>
    </span>
    <input
      className="mt-1 h-1.5 w-full cursor-pointer"
      disabled={disabled}
      max={max}
      min={min}
      onChange={/* sliderChange 把滑块值回传给父组件并实时应用。 */ event => onChange(Number(event.target.value))}
      style={{ accentColor: 'rgb(var(--color-success-500))' }}
      type="range"
      value={value}
    />
    <span className="mt-1 block text-[11px] leading-4 text-muted">{hint}</span>
  </label>
);

/** WallpaperDialog 提供图片或动态视频壁纸上传与透明度/模糊/暗化等实时调节。 */
const WallpaperDialog: React.FC<WallpaperDialogProps> = ({ onClose }) => {
  /** config 保存当前壁纸参数，初始值来自原生持久化配置。 */
  const [config, setConfig] = useState<WallpaperConfig>(() => readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
  /** notice 保存选图失败或移除成功等轻量提示。 */
  const [notice, setNotice] = useState('');
  /** previewBroken 在媒体尚未生成或加载失败时隐藏预览。 */
  const [previewBroken, setPreviewBroken] = useState(false);

  useEffect(/* effect 监听原生选图完成回调并同步最新配置。 */ () => {
    const off = onWallpaperPicked(() => {
      setConfig(readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
      setPreviewBroken(false);
      // 更换壁纸后通知「跟随壁纸」主题重新取明暗建议。
      window.dispatchEvent(new Event(WALLPAPER_THEME_EVENT));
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
    // 壁纸开关、媒体切换或参数变化后，让「跟随壁纸」主题立即重新评估。
    window.dispatchEvent(new Event(WALLPAPER_THEME_EVENT));
  };

  /** handlePickImage 调起系统相册选择静态壁纸。 */
  const handlePickImage = (): void => {
    setNotice('');
    if (!pickWallpaperImage()) setNotice('当前环境不支持上传壁纸，请在独立 App 内使用');
  };

  /** handlePickVideo 调起系统文件选择器选择动态壁纸视频。 */
  const handlePickVideo = (): void => {
    setNotice('');
    if (!pickWallpaperVideo()) setNotice('当前环境不支持上传动态壁纸，请在独立 App 内使用');
  };

  /** handleSwitchMedia 在已上传的图片与视频之间切换。 */
  const handleSwitchMedia = (media: 'image' | 'video'): void => {
    setNotice('');
    if (switchWallpaperMedia(media)) {
      setConfig(readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
      setPreviewBroken(false);
    } else {
      setNotice('该类型的壁纸尚未上传，请先选择对应文件');
    }
  };

  /** handleClear 移除全部壁纸媒体并关闭开关。 */
  const handleClear = (): void => {
    clearWallpaperImage();
    setConfig(readWallpaperConfig() || DEFAULT_WALLPAPER_CONFIG);
    setPreviewBroken(true);
    setNotice('已移除壁纸，参数已保留，下次上传可继续沿用');
  };

  /** handleReset 只恢复默认调节参数，不删除已上传的图片或视频。 */
  const handleReset = (): void => {
    const next = {
      ...DEFAULT_WALLPAPER_CONFIG,
      hasImage: config.hasImage,
      hasVideo: config.hasVideo,
      media: config.media,
      enabled: config.enabled,
      version: config.version,
    };
    setConfig(next);
    saveWallpaperConfig(next);
    setNotice('参数已恢复默认');
  };

  const isVideo = config.media === 'video' && config.hasVideo;
  const usable = isVideo ? config.hasVideo : config.hasImage;
  const showPreview = usable && !previewBroken;
  const bothMedia = config.hasImage && config.hasVideo;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="wallpaper-dialog-title">
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={onClose} />
      <div className="wp-solid relative flex max-h-[90dvh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/60 px-4 py-3.5">
          <div className="min-w-0">
            <h3 id="wallpaper-dialog-title" className="text-xl font-bold tracking-tight text-ink">自定义壁纸</h3>
            <p className="mt-0.5 text-xs text-muted">支持图片或动态视频，随一键备份一起保存</p>
          </div>
          <button
            aria-label="关闭壁纸设置"
            className="ios-icon-btn h-10 w-10 shrink-0"
            onClick={onClose}
            type="button"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <section className="ios-card p-3">
            <div className="flex items-center gap-3">
              <button
                className="flex h-[68px] w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-canvas text-muted"
                onClick={isVideo ? handlePickVideo : handlePickImage}
                type="button"
                title="点击更换当前壁纸"
              >
                {showPreview ? (
                  isVideo ? (
                    <video
                      key={`video-${config.version}`}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="h-full w-full object-cover"
                      onError={/* previewError 视频加载失败时回退占位图标。 */ () => setPreviewBroken(true)}
                      src={`/wallpaper_video?v=${config.version}`}
                    />
                  ) : (
                    <img
                      alt="当前壁纸预览"
                      className="h-full w-full object-cover"
                      onError={/* previewError 图片加载失败时回退占位图标。 */ () => setPreviewBroken(true)}
                      src={`/wallpaper?v=${config.version}`}
                    />
                  )
                ) : isVideo ? (
                  <Film className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-ink">
                  {usable ? (isVideo ? '已上传动态视频' : '已上传壁纸图片') : '尚未上传壁纸'}
                </div>
                <div className="mt-0.5 text-[11px] leading-4 text-muted">
                  {usable ? '点缩略图可重新选择，壁纸仅存本机' : '上传图片或 20MB 内 mp4 / webm 视频'}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <button
                    className={`ios-btn-secondary inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 px-3 text-xs ${!isVideo && usable ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
                    onClick={handlePickImage}
                    type="button"
                  >
                    <ImagePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {config.hasImage ? '更换图片' : '上传图片'}
                  </button>
                  <button
                    className={`ios-btn-secondary inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 px-3 text-xs ${isVideo ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
                    onClick={handlePickVideo}
                    type="button"
                  >
                    <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {config.hasVideo ? '更换视频' : '上传视频'}
                  </button>
                </div>
              </div>
            </div>
            {bothMedia && (
              <div className="mt-3 ios-segmented grid w-full grid-cols-2">
                {(['image', 'video'] as const).map(media => (
                  <button
                    key={media}
                    type="button"
                    onClick={/* mediaClick 切换已上传的图片或视频壁纸。 */ () => handleSwitchMedia(media)}
                    className={`ios-segment ${config.media === media ? 'is-active' : ''}`}
                  >
                    {media === 'image' ? '静态图片' : '动态视频'}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="ios-card space-y-3 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">启用壁纸</span>
              <input
                checked={config.enabled && usable}
                className="h-4 w-4"
                disabled={!usable}
                onChange={/* toggleEnabled 切换壁纸显示开关。 */ event => update({ enabled: event.target.checked })}
                style={{ accentColor: 'rgb(var(--color-success-500))' }}
                type="checkbox"
              />
            </label>
            <div className="space-y-2.5 border-t border-line/60 pt-2.5">
              <WallpaperSlider
                disabled={!usable}
                hint="壁纸本身的显示浓度，越高越明显"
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
                hint="叠加暗色遮罩，浅色壁纸建议 20% 以上"
                label="暗化遮罩"
                max={70}
                min={0}
                onChange={/* dimChange 实时调整暗化强度。 */ value => update({ dim: value })}
                unit="%"
                value={config.dim}
              />
              <WallpaperSlider
                disabled={!usable}
                hint="越大卡片越通透，文字看不清时调小"
                label="卡片透明度"
                max={85}
                min={0}
                onChange={/* cardTransparencyChange 实时调整卡片透明度（与原生 cardAlpha 反向映射）。 */ value => update({ cardAlpha: 100 - value })}
                unit="%"
                value={100 - config.cardAlpha}
              />
            </div>
          </section>

          <section className="ios-card space-y-3 p-3">
            <div>
              <div className="mb-1.5 text-xs font-bold text-ink">填充方式{isVideo ? '（视频）' : ''}</div>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-line/70 bg-surface-subtle p-1">
                {fitOptions.map(option => (
                  <button
                    className={`min-h-[32px] rounded-lg text-[11px] font-bold ${config.fit === option.value ? 'ios-btn-primary' : 'text-muted'}`}
                    disabled={!usable || (isVideo && option.value === 'tile')}
                    key={option.value}
                    onClick={/* fitClick 切换壁纸填充方式。 */ () => update({ fit: option.value })}
                    type="button"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-bold text-ink">生效外观</div>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-line/70 bg-surface-subtle p-1">
                {scopeOptions.map(option => (
                  <button
                    className={`min-h-[32px] rounded-lg text-[11px] font-bold ${config.scope === option.value ? 'ios-btn-primary' : 'text-muted'}`}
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
          </section>

          {notice ? <p className="px-1 text-xs text-muted" role="status">{notice}</p> : null}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line/60 px-4 py-3">
          <div className="flex items-center gap-1">
            <button
              className="ios-btn-secondary inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold"
              disabled={!usable}
              onClick={handleReset}
              type="button"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              默认参数
            </button>
            <button
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold text-danger-600 hover:opacity-80 disabled:opacity-40"
              disabled={!usable}
              onClick={handleClear}
              type="button"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              移除
            </button>
          </div>
          <button
            className="ios-btn-primary min-h-[34px] rounded-xl px-5 text-xs font-bold"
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
