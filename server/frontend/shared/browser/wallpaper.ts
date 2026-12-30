/** wallpaper 仅在独立安卓 App 内提供自定义壁纸桥接，桌面浏览器不展示相关入口。 */

/** WallpaperConfig 描述原生壁纸的全部可调参数。 */
export interface WallpaperConfig {
  /** enabled 表示是否显示壁纸。 */
  enabled: boolean;
  /** opacity 是壁纸不透明度（0~100）。 */
  opacity: number;
  /** blur 是壁纸模糊半径，单位 px（0~20）。 */
  blur: number;
  /** dim 是壁纸暗化遮罩强度（0~70），用于保证文字可读。 */
  dim: number;
  /** cardAlpha 是卡片与页面表面的不透明度（15~100），越小越能透出壁纸。 */
  cardAlpha: number;
  /** fit 是壁纸填充方式：cover 覆盖 / contain 适应 / tile 平铺。 */
  fit: 'cover' | 'contain' | 'tile';
  /** scope 控制壁纸在哪种外观下生效：both / light / dark。 */
  scope: 'both' | 'light' | 'dark';
  /** media 选择当前生效的壁纸类型：image 静态图片 / video 动态视频。 */
  media: 'image' | 'video';
  /** version 在更换图片或视频时递增，用于刷新 WebView 缓存。 */
  version: number;
  /** hasImage 表示本机是否已经上传过壁纸图片。 */
  hasImage: boolean;
  /** hasVideo 表示本机是否已经上传过动态壁纸视频。 */
  hasVideo: boolean;
}

/** NativeWallpaperBridge 描述独立安卓 App 注入的原生桥接方法。 */
interface NativeWallpaperBridge {
  /** getConfig 返回 JSON 格式的当前壁纸配置。 */
  getConfig?: () => string;
  /** pick 打开系统相册选择图片。 */
  pick?: () => void;
  /** pickVideo 打开系统文件选择器选择动态壁纸视频。 */
  pickVideo?: () => void;
  /** switchMedia 在已上传的图片与视频之间切换。 */
  switchMedia?: (media: 'image' | 'video') => boolean;
  /** setConfig 保存并立即应用新的壁纸配置。 */
  setConfig?: (json: string) => void;
  /** clear 移除壁纸图片与视频并关闭壁纸。 */
  clear?: () => void;
}

/** DEFAULT_WALLPAPER_CONFIG 是首次启用时的默认参数，保证文字清晰可读。 */
export const DEFAULT_WALLPAPER_CONFIG: WallpaperConfig = {
  enabled: true,
  opacity: 85,
  blur: 4,
  dim: 12,
  cardAlpha: 68,
  fit: 'cover',
  scope: 'both',
  media: 'image',
  version: 1,
  hasImage: false,
  hasVideo: false,
};

/** nativeWallpaper 安全读取原生壁纸桥，非独立 App 环境返回 null。 */
export const nativeWallpaper = (): NativeWallpaperBridge | null => {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { XianyuWallpaper?: NativeWallpaperBridge }).XianyuWallpaper;
  return bridge && typeof bridge.getConfig === 'function' ? bridge : null;
};

/** readWallpaperConfig 读取当前壁纸配置；原生桥不存在或数据损坏时返回 null。 */
export const readWallpaperConfig = (): WallpaperConfig | null => {
  const bridge = nativeWallpaper();
  if (!bridge) return null;
  try {
    const parsed: unknown = JSON.parse(bridge.getConfig?.() || '{}');
    if (!parsed || typeof parsed !== 'object') return null;
    const data = parsed as Partial<WallpaperConfig>;
    const merged = { ...DEFAULT_WALLPAPER_CONFIG, ...data };
    // 兼容旧版默认参数：旧默认几乎不透出壁纸，首次读取时自动放宽到通透默认值。
    if (merged.opacity === 70 && merged.dim === 20 && merged.cardAlpha === 88) {
      return { ...merged, opacity: DEFAULT_WALLPAPER_CONFIG.opacity, dim: DEFAULT_WALLPAPER_CONFIG.dim, cardAlpha: DEFAULT_WALLPAPER_CONFIG.cardAlpha };
    }
    if (!data.media && merged.hasVideo && !merged.hasImage) return { ...merged, media: 'video' };
    return merged;
  } catch {
    return null;
  }
};

/** saveWallpaperConfig 将配置写回原生并立即应用到当前页面。 */
export const saveWallpaperConfig = (config: WallpaperConfig): void => {
  nativeWallpaper()?.setConfig?.(JSON.stringify(config));
};

/** pickWallpaperImage 调起系统相册，选图完成后由原生回调刷新面板。 */
export const pickWallpaperImage = (): boolean => {
  const bridge = nativeWallpaper();
  if (!bridge?.pick) return false;
  bridge.pick();
  return true;
};

/** pickWallpaperVideo 调起系统视频选择器，选好后由原生回调刷新面板。 */
export const pickWallpaperVideo = (): boolean => {
  const bridge = nativeWallpaper();
  if (!bridge?.pickVideo) return false;
  bridge.pickVideo();
  return true;
};

/** switchWallpaperMedia 在已上传的图片与视频之间切换。 */
export const switchWallpaperMedia = (media: 'image' | 'video'): boolean =>
  nativeWallpaper()?.switchMedia?.(media) ?? false;

/** clearWallpaperImage 删除壁纸图片与视频并关闭壁纸。 */
export const clearWallpaperImage = (): void => {
  nativeWallpaper()?.clear?.();
};

/** onWallpaperPicked 注册原生选图 / 设置变更后的刷新回调，返回解除注册函数。 */
export const onWallpaperPicked = (callback: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const host = window as unknown as { XianyuWallpaperCallback?: () => void };
  const previous = host.XianyuWallpaperCallback;
  host.XianyuWallpaperCallback = callback;
  return () => {
    if (host.XianyuWallpaperCallback === callback) host.XianyuWallpaperCallback = previous;
  };
};
