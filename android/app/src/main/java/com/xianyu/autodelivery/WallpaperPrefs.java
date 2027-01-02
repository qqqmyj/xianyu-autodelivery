package com.xianyu.autodelivery;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 自定义壁纸：图片与配置都保存在 App 私有 files/wallpaper 下，
 * 因此会随现有「一键备份配置 / 一键恢复配置」自动迁移。
 */
public final class WallpaperPrefs {
    private static final String DIR = "wallpaper";
    private static final String CFG = "config.json";
    private static final String IMG_JPG = "image.jpg";
    private static final String IMG_PNG = "image.png";
    private static final String IMG_WEBP = "image.webp";
    private static final String VID_MP4 = "video.mp4";
    private static final String VID_WEBM = "video.webm";
    private static final int MAX_RAW_BYTES = 4 * 1024 * 1024;
    private static final int MAX_EDGE = 1920;
    private static final int MAX_IMAGE_BYTES = 30 * 1024 * 1024;
    private static final int MAX_VIDEO_BYTES = 20 * 1024 * 1024;

    private WallpaperPrefs() {
    }

    /** Config 是壁纸的全部可调参数。 */
    public static final class Config {
        public boolean enabled = true;
        public int opacity = 85;      // 壁纸浓度 0~100
        public int blur = 4;          // 模糊半径 0~20 px
        public int dim = 12;          // 暗化遮罩 0~70 %
        public int cardAlpha = 68;    // 卡片不透明度 15~100 %
        public String fit = "cover";  // cover / contain / tile
        public String scope = "both"; // both / light / dark
        public String media = "image";// image / video
        public int version = 1;       // 换图递增，避免 WebView 缓存旧图

        public String toJsonString(Context ctx) {
            JSONObject o = new JSONObject();
            try {
                o.put("enabled", enabled);
                o.put("opacity", opacity);
                o.put("blur", blur);
                o.put("dim", dim);
                o.put("cardAlpha", cardAlpha);
                o.put("fit", fit);
                o.put("scope", scope);
                o.put("media", media);
                o.put("version", version);
                o.put("hasImage", imageFile(ctx) != null);
                o.put("hasVideo", videoFile(ctx) != null);
            } catch (Exception ignored) {
            }
            return o.toString();
        }

        public static Config fromJson(String raw) {
            Config c = new Config();
            if (raw == null || raw.trim().isEmpty()) return c;
            try {
                JSONObject o = new JSONObject(raw);
                if (o.has("enabled")) c.enabled = o.getBoolean("enabled");
                if (o.has("opacity")) c.opacity = clamp(o.optInt("opacity", c.opacity), 0, 100);
                if (o.has("blur")) c.blur = clamp(o.optInt("blur", c.blur), 0, 20);
                if (o.has("dim")) c.dim = clamp(o.optInt("dim", c.dim), 0, 70);
                if (o.has("cardAlpha")) c.cardAlpha = clamp(o.optInt("cardAlpha", c.cardAlpha), 15, 100);
                // 旧版默认参数（壁纸 70% + 暗化 20% + 卡片 88%）几乎不透出背景，升级时一次性放宽到通透默认值；
                // 用户手动调过任意一项则保持原设置不变。
                if (o.optInt("opacity", -1) == 70 && o.optInt("dim", -1) == 20 && o.optInt("cardAlpha", -1) == 88) {
                    c.opacity = 85;
                    c.dim = 12;
                    c.cardAlpha = 68;
                }
                if (o.has("fit")) {
                    String v = o.optString("fit", "cover");
                    if ("contain".equals(v) || "tile".equals(v) || "cover".equals(v)) c.fit = v;
                }
                if (o.has("scope")) {
                    String v = o.optString("scope", "both");
                    if ("light".equals(v) || "dark".equals(v) || "both".equals(v)) c.scope = v;
                }
                if (o.has("media")) {
                    String v = o.optString("media", "image");
                    if ("video".equals(v) || "image".equals(v)) c.media = v;
                }
                if (o.has("version")) c.version = Math.max(1, o.optInt("version", 1));
            } catch (Exception ignored) {
            }
            return c;
        }
    }

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    /** 给逗号分隔的选择器列表逐项追加相同前缀，避免重复书写长选择器。 */
    private static String withPrefix(String prefix, String selectors) {
        String[] parts = selectors.split(",");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(prefix).append(parts[i].trim());
        }
        return sb.toString();
    }

    public static File dir(Context ctx) {
        File d = new File(ctx.getFilesDir(), DIR);
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** 返回当前壁纸图片文件，不存在时返回 null。 */
    public static File imageFile(Context ctx) {
        File d = new File(ctx.getFilesDir(), DIR);
        for (String name : new String[]{IMG_JPG, IMG_PNG, IMG_WEBP}) {
            File f = new File(d, name);
            if (f.isFile() && f.length() > 0) return f;
        }
        return null;
    }

    /** 返回当前动态壁纸视频文件，不存在时返回 null。 */
    public static File videoFile(Context ctx) {
        File d = new File(ctx.getFilesDir(), DIR);
        for (String name : new String[]{VID_MP4, VID_WEBM}) {
            File f = new File(d, name);
            if (f.isFile() && f.length() > 0) return f;
        }
        return null;
    }

    /** 返回按 media 设定选中的壁纸媒体文件；目标类型缺失时回退到另一种已上传媒体。 */
    private static File activeMediaFile(Context ctx, Config c) {
        File preferred = "video".equals(c.media) ? videoFile(ctx) : imageFile(ctx);
        return preferred != null ? preferred : ("video".equals(c.media) ? imageFile(ctx) : videoFile(ctx));
    }

    /** 判断当前实际生效的媒体类型（image / video / none）。 */
    private static String activeMedia(Context ctx, Config c) {
        if (!c.enabled) return "none";
        if ("video".equals(c.media) && videoFile(ctx) != null) return "video";
        if (imageFile(ctx) != null) return "image";
        if (videoFile(ctx) != null) return "video";
        return "none";
    }

    public static String mimeOf(File f) {
        String n = f.getName().toLowerCase(java.util.Locale.ROOT);
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".mp4")) return "video/mp4";
        return "image/jpeg";
    }

    private static Boolean cachedDark = null;
    private static String cachedDarkKey = "";

    /** 根据当前生效壁纸的平均亮度给出建议外观：true 深色 / false 浅色 / null 无可用壁纸。 */
    public static Boolean wallpaperDark(Context ctx) {
        try {
            Config c = load(ctx);
            File f = activeMediaFile(ctx, c);
            if (!c.enabled || f == null) return null;
            String key = f.getAbsolutePath() + "|" + f.lastModified() + "|" + f.length() + "|" + activeMedia(ctx, c);
            if (cachedDark != null && key.equals(cachedDarkKey)) return cachedDark;
            Bitmap sample = decodeWallpaperSample(ctx, c, f);
            if (sample == null) return null;
            int w = sample.getWidth();
            int h = sample.getHeight();
            if (w <= 0 || h <= 0) return null;
            double sum = 0;
            int count = 0;
            int stepX = Math.max(1, w / 12);
            int stepY = Math.max(1, h / 12);
            for (int y = stepY / 2; y < h; y += stepY) {
                for (int x = stepX / 2; x < w; x += stepX) {
                    int pixel = sample.getPixel(x, y);
                    int r = (pixel >> 16) & 0xff;
                    int g = (pixel >> 8) & 0xff;
                    int b = pixel & 0xff;
                    sum += 0.299 * r + 0.587 * g + 0.114 * b;
                    count++;
                }
            }
            sample.recycle();
            if (count == 0) return null;
            Boolean dark = sum / count < 128;
            cachedDark = dark;
            cachedDarkKey = key;
            return dark;
        } catch (Exception ignored) {
            return null;
        }
    }

    /** 把当前壁纸解码成不超过 96px 的小图用于取平均亮度；视频取首帧，API 27 以下返回 null。 */
    private static Bitmap decodeWallpaperSample(Context ctx, Config c, File f) {
        try {
            if ("video".equals(activeMedia(ctx, c))) {
                if (Build.VERSION.SDK_INT < 27) return null;
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(f.getAbsolutePath());
                    Bitmap frame = retriever.getFrameAtTime(0);
                    if (frame == null) return null;
                    int fw = Math.max(1, frame.getWidth());
                    int fh = Math.max(1, frame.getHeight());
                    int maxEdge = Math.max(fw, fh);
                    if (maxEdge <= 160) return frame;
                    float scale = 96f / maxEdge;
                    Bitmap small = Bitmap.createScaledBitmap(frame,
                            Math.max(1, Math.round(fw * scale)), Math.max(1, Math.round(fh * scale)), true);
                    if (small != frame) frame.recycle();
                    return small;
                } finally {
                    try { retriever.release(); } catch (Exception ignored) { }
                }
            }
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), bounds);
            int sample = 1;
            int w = Math.max(1, bounds.outWidth);
            int h = Math.max(1, bounds.outHeight);
            while (w / sample > 96 || h / sample > 96) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            return BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static Config load(Context ctx) {
        File f = new File(dir(ctx), CFG);
        if (!f.isFile()) return new Config();
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return Config.fromJson(new String(bos.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return new Config();
        }
    }

    public static void save(Context ctx, Config c) {
        File d = dir(ctx);
        File tmp = new File(d, CFG + ".tmp");
        File dst = new File(d, CFG);
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(c.toJsonString(ctx).getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return;
        }
        if (dst.exists()) dst.delete();
        tmp.renameTo(dst);
    }

    /** 从相册选中的图片读取、按需缩放压缩并保存为当前壁纸；成功返回 true。 */
    public static boolean saveImage(Context ctx, Uri uri) {
        if (uri == null) return false;
        File d = dir(ctx);
        try {
            byte[] raw = readAll(ctx.getContentResolver().openInputStream(uri), MAX_IMAGE_BYTES + 1);
            if (raw == null || raw.length == 0) return false;
            String ext = IMG_JPG;
            byte[] out = raw;
            if (raw.length > MAX_RAW_BYTES) {
                BitmapFactory.Options bo = new BitmapFactory.Options();
                bo.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(raw, 0, raw.length, bo);
                int max = Math.max(bo.outWidth, bo.outHeight);
                int sample = 1;
                while (max / sample > MAX_EDGE * 2) sample *= 2;
                BitmapFactory.Options opt = new BitmapFactory.Options();
                opt.inSampleSize = Math.max(1, sample);
                Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length, opt);
                if (bmp == null) return false;
                int w = bmp.getWidth();
                int h = bmp.getHeight();
                double scale = Math.min(1.0, (double) MAX_EDGE / Math.max(w, h));
                if (scale < 1.0) {
                    Bitmap resized = Bitmap.createScaledBitmap(bmp, Math.max(1, (int) (w * scale)),
                            Math.max(1, (int) (h * scale)), true);
                    bmp.recycle();
                    bmp = resized;
                }
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 85, bos);
                bmp.recycle();
                out = bos.toByteArray();
            } else {
                String mime = ctx.getContentResolver().getType(uri);
                if ("image/png".equals(mime)) ext = IMG_PNG;
                else if ("image/webp".equals(mime)) ext = IMG_WEBP;
            }
            // 删除旧扩展名的壁纸文件，只保留一份
            for (String name : new String[]{IMG_JPG, IMG_PNG, IMG_WEBP}) {
                File old = new File(d, name);
                if (!name.equals(ext) && old.exists()) old.delete();
            }
            File tmp = new File(d, ext + ".tmp");
            File dst = new File(d, ext);
            try (OutputStream fos = new FileOutputStream(tmp)) {
                fos.write(out);
            }
            if (dst.exists()) dst.delete();
            if (!tmp.renameTo(dst)) return false;
            Config c = load(ctx);
            c.enabled = true;
            c.media = "image";
            c.version++;
            save(ctx, c);
            return true;
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "save wallpaper failed", e);
            return false;
        }
    }

    /** 从相册选中的视频保存为动态壁纸（限 20MB，支持 mp4 / webm），并异步完成编码兼容处理。 */
    public static boolean saveVideo(Context ctx, Uri uri, WallpaperVideoCompat.Callback onCompat) {
        if (uri == null) return false;
        File d = dir(ctx);
        try {
            String mime = ctx.getContentResolver().getType(uri);
            String ext = VID_MP4;
            if (mime != null && mime.toLowerCase(java.util.Locale.ROOT).contains("webm")) ext = VID_WEBM;
            else if (mime != null && !mime.toLowerCase(java.util.Locale.ROOT).startsWith("video/")) return false;
            byte[] raw = readAll(ctx.getContentResolver().openInputStream(uri), MAX_VIDEO_BYTES + 1);
            if (raw == null || raw.length == 0 || raw.length > MAX_VIDEO_BYTES) return false;
            for (String name : new String[]{VID_MP4, VID_WEBM}) {
                File old = new File(d, name);
                if (!name.equals(ext) && old.exists()) old.delete();
            }
            File tmp = new File(d, ext + ".tmp");
            File dst = new File(d, ext);
            try (OutputStream fos = new FileOutputStream(tmp)) {
                fos.write(raw);
            }
            if (dst.exists()) dst.delete();
            if (!tmp.renameTo(dst)) return false;
            Config c = load(ctx);
            c.enabled = true;
            c.media = "video";
            c.version++;
            save(ctx, c);
            WallpaperVideoCompat.ensureCompatible(ctx, dst, onCompat);
            return true;
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "save video wallpaper failed", e);
            return false;
        }
    }

    /** 在已上传的图片 / 视频之间切换，不重新上传时返回 false。 */
    public static boolean switchMedia(Context ctx, String media) {
        File target = "video".equals(media) ? videoFile(ctx) : imageFile(ctx);
        if (target == null) return false;
        Config c = load(ctx);
        c.media = "video".equals(media) ? "video" : "image";
        c.enabled = true;
        c.version++;
        save(ctx, c);
        return true;
    }

    private static byte[] readAll(InputStream in, int limit) throws Exception {
        if (in == null) return null;
        try (InputStream is = in) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (bos.size() > limit) break;
            }
            return bos.toByteArray();
        }
    }

    /** 移除壁纸图片与视频并关闭壁纸（保留滑块参数，方便下次换图继续用）。 */
    public static void clear(Context ctx) {
        File d = dir(ctx);
        for (String name : new String[]{IMG_JPG, IMG_PNG, IMG_WEBP, VID_MP4, VID_WEBM}) {
            File f = new File(d, name);
            if (f.exists()) f.delete();
        }
        Config c = load(ctx);
        c.enabled = false;
        c.version++;
        save(ctx, c);
    }

    /** 当前生效的动态壁纸视频地址；非视频模式返回空串。 */
    private static String videoUrl(Context ctx, Config c) {
        return "video".equals(activeMedia(ctx, c)) ? "http://127.0.0.1:59188/wallpaper_video?v=" + c.version : "";
    }

    /** 构造注入网页的 CSS：图片或动态视频底层 + 半透明卡片表面，浅/深色可分别控制。 */
    public static String buildCss(Context ctx, Config c) {
        String kind = activeMedia(ctx, c);
        if ("none".equals(kind)) return "html[data-wallpaper]{--xy-wp:none}";
        String url = "http://127.0.0.1:59188/wallpaper?v=" + c.version;
        String size;
        String repeat;
        if ("contain".equals(c.fit)) {
            size = "contain";
            repeat = "no-repeat";
        } else if ("tile".equals(c.fit)) {
            size = "360px";
            repeat = "repeat";
        } else {
            size = "cover";
            repeat = "no-repeat";
        }
        double card = c.cardAlpha / 100.0;
        double soft = Math.max(0.12, card - 0.06);
        // 弹窗承载表单和长段文字，保持更高不透明度避免透出背后页面造成叠影。
        double modal = Math.min(0.97, Math.max(0.92, card + 0.24));
        // 承载说明文字与表单的卡片保留最低可读性，避免壁纸过透时文字无法辨认。
        double readable = Math.max(0.84, card);
        String cardS = String.format(java.util.Locale.ROOT, "%.3f", card);
        String softS = String.format(java.util.Locale.ROOT, "%.3f", soft);
        String modalS = String.format(java.util.Locale.ROOT, "%.3f", modal);
        String readableS = String.format(java.util.Locale.ROOT, "%.3f", readable);
        String dimS = String.format(java.util.Locale.ROOT, "%.3f", c.dim / 100.0);
        String opS = String.format(java.util.Locale.ROOT, "%.3f", c.opacity / 100.0);

        StringBuilder sb = new StringBuilder();
        // 动态视频壁纸改由安卓原生 TextureView 在 WebView 下层播放，
        // 页面内不再插入任何 video 元素，历史版本残留的 #xy-wp-video 也强制隐藏。
        sb.append("#xy-wp-video{display:none!important;}")
          .append("html[data-wallpaper=\"on\"] body{position:relative;z-index:0;background-color:transparent!important;}");
        if ("video".equals(kind)) {
            sb.append("html[data-wallpaper=\"on\"] body::before{content:none!important;display:none!important;}");
        } else {
            sb.append("html[data-wallpaper=\"on\"] body::before{content:\"\";position:fixed;inset:-28px;z-index:-2;")
              .append("pointer-events:none;background-image:url(\"").append(url).append("\");")
              .append("background-size:").append(size).append(";background-repeat:").append(repeat)
              .append(";background-position:center;filter:blur(").append(c.blur).append("px);")
              .append("opacity:").append(opS).append(";transform:scale(1.02);}");
        }
        sb.append("html[data-wallpaper=\"on\"] body::after{content:\"\";position:fixed;inset:0;z-index:-1;")
          .append("pointer-events:none;background:rgba(0,0,0,").append(dimS).append(");}");

        // Tailwind 的背景类通过 --tw-bg-opacity 读取透明度；统一覆盖常见表面类即可透出壁纸，
        // 且不影响 text-white（它独立映射 --color-on-accent，始终是实心白字）。
        String surfaceSelector = "html[data-wallpaper=\"on\"] .bg-white,"
                + "html[data-wallpaper=\"on\"] .bg-surface,"
                + "html[data-wallpaper=\"on\"] .bg-surface-subtle,"
                + "html[data-wallpaper=\"on\"] .bg-surface-muted,"
                + "html[data-wallpaper=\"on\"] .bg-canvas,"
                + "html[data-wallpaper=\"on\"] .bg-gray-50,"
                + "html[data-wallpaper=\"on\"] .bg-gray-100,"
                + "html[data-wallpaper=\"on\"] .bg-gray-200,"
                + "html[data-wallpaper=\"on\"] .bg-neutral-50,"
                + "html[data-wallpaper=\"on\"] .bg-neutral-100,"
                + "html[data-wallpaper=\"on\"] .ios-card,"
                + "html[data-wallpaper=\"on\"] .ios-input,"
                + "html[data-wallpaper=\"on\"] .ios-btn-secondary";
        sb.append(surfaceSelector).append("{--tw-bg-opacity:").append(cardS).append("!important;}")
          .append("html[data-wallpaper=\"on\"] .bg-surface-subtle,"
                + "html[data-wallpaper=\"on\"] .bg-gray-50,"
                + "html[data-wallpaper=\"on\"] .bg-gray-100,"
                + "html[data-wallpaper=\"on\"] .bg-neutral-50{--tw-bg-opacity:").append(softS).append("!important;}");

        // .ios-card / .ios-input / .ios-btn-secondary 等自定义表面原本用实心 rgb(...) 背景，
        // 不读 Tailwind 的 --tw-bg-opacity；这里再直接覆盖 background-color，确保白色卡片随滑块变通透。
        String customSurface = ".ios-card,.ios-input,.ios-btn-secondary";
        sb.append(withPrefix("html[data-wallpaper=\"on\"] ", customSurface))
          .append("{background-color:rgb(var(--color-surface) / ").append(cardS).append(")!important;}")
          .append("html[data-wallpaper=\"on\"] .modal-overlay-centered .modal-container,"
                + "html[data-wallpaper=\"on\"] .modal-overlay-centered .modal-header,"
                + "html[data-wallpaper=\"on\"] .modal-overlay-centered .modal-footer,"
                + "html[data-wallpaper=\"on\"] .wp-solid"
                + "{background-color:rgb(var(--color-white) / ").append(modalS).append(")!important;"
                + "--tw-bg-opacity:").append(modalS).append("!important;}")
          .append("html[data-wallpaper=\"on\"] .wp-readable{background-color:rgb(var(--color-surface) / ").append(readableS).append(")!important;--tw-bg-opacity:").append(readableS).append("!important;backdrop-filter:blur(6px);}")
          .append("html[data-wallpaper=\"on\"] .ios-btn-secondary:hover{background-color:rgb(var(--color-surface-subtle) / ").append(softS).append(")!important;}")
          .append("html[data-wallpaper=\"on\"] :where(input, textarea, select):focus{background-color:rgb(var(--color-surface) / ").append(cardS).append(")!important;}")
          .append("html[data-wallpaper=\"on\"][data-theme=\"dark\"] :where(input, textarea, select):focus{background-color:rgb(var(--color-surface-subtle) / ").append(softS).append(")!important;}");

        if ("light".equals(c.scope)) {
            String off = "html[data-wallpaper=\"on\"][data-theme=\"dark\"] ";
            sb.append(off).append("body::before,").append(off).append("body::after,").append(off).append("#xy-wp-video{display:none!important;}")
              .append(off).append("body{background-color:rgb(var(--color-canvas))!important;}")
              .append(withPrefix(off, ".bg-white,.bg-surface,.bg-surface-subtle,.bg-canvas,.ios-card,.ios-input,.ios-btn-secondary,.wp-readable"))
              .append("{--tw-bg-opacity:1!important;background-color:rgb(var(--color-surface))!important;}")
              .append(off).append(".modal-overlay-centered .modal-container,")
              .append(off).append(".modal-overlay-centered .modal-header,")
              .append(off).append(".modal-overlay-centered .modal-footer,")
              .append(off).append(".wp-solid{background-color:rgb(var(--color-white))!important;--tw-bg-opacity:1!important;}")
              .append(off).append(":where(input, textarea, select):focus{background-color:rgb(var(--color-surface-subtle))!important;}");
        } else if ("dark".equals(c.scope)) {
            String off = "html[data-wallpaper=\"on\"]:not([data-theme=\"dark\"]) ";
            sb.append(off).append("body::before,").append(off).append("body::after,").append(off).append("#xy-wp-video{display:none!important;}")
              .append(off).append("body{background-color:rgb(var(--color-canvas))!important;}")
              .append(withPrefix(off, ".bg-white,.bg-surface,.bg-surface-subtle,.bg-canvas,.ios-card,.ios-input,.ios-btn-secondary,.wp-readable"))
              .append("{--tw-bg-opacity:1!important;background-color:rgb(var(--color-surface))!important;}")
              .append(off).append(".modal-overlay-centered .modal-container,")
              .append(off).append(".modal-overlay-centered .modal-header,")
              .append(off).append(".modal-overlay-centered .modal-footer,")
              .append(off).append(".wp-solid{background-color:rgb(var(--color-white))!important;--tw-bg-opacity:1!important;}")
              .append(off).append(":where(input, textarea, select):focus{background-color:rgb(var(--color-surface))!important;}");
        }
        return sb.toString();
    }

    /** 把当前壁纸样式注入网页，配置变更时立即生效无需刷新页面。 */
    public static void inject(Context ctx, WebView view) {
        if (view == null) return;
        Config c = load(ctx);
        String kind = activeMedia(ctx, c);
        boolean active = !"none".equals(kind);
        String css = buildCss(ctx, c);
        String b64 = Base64.encodeToString(css.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        // 动态视频壁纸由原生 TextureView + MediaPlayer 承载，网页内不创建 video 元素，
        // 只清理旧版本可能残留的播放器节点，避免出现占满页面的巨大播放器。
        String cleanup = "(function(){var v=document.getElementById('xy-wp-video');if(v)v.remove();"
                + "var s=document.getElementById('xy-wp-style');"
                + "if(!s){s=document.createElement('style');s.id='xy-wp-style';document.head.appendChild(s);}"
                + "s.textContent=atob('" + b64 + "');"
                + "document.documentElement.setAttribute('data-wallpaper','" + (active ? "on" : "off") + "');})();";
        String js = cleanup;
        try {
            view.evaluateJavascript(js, null);
        } catch (Exception ignored) {
        }
    }

    /** 供 WebView 拦截 /wallpaper 请求返回本地图片文件。 */
    public static ByteArrayInputStream placeholder() {
        return new ByteArrayInputStream(new byte[0]);
    }
}
