package com.xianyu.autodelivery;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.view.Surface;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 动态壁纸视频兼容层：先探测原生播放器能否直接解码，不能则把原视频自动转成
 * 通用 H.264 / 无音轨 / 720p 以内的 mp4，解决 HEVC、10bit、VP9、异常音频轨等
 * 导致「有的视频能播、有的不能播」的问题。
 */
public final class WallpaperVideoCompat {
    private static final int MAX_EDGE = 960;
    private static final int PROBE_TIMEOUT_MS = 4000;
    private static final int TRANSCODE_TIMEOUT_MS = 90000;

    /** Result 表示兼容检查结果：converted 为 true 表示已自动转成通用格式。 */
    public static final class Result {
        public final boolean ok;
        public final boolean converted;
        public final String message;

        Result(boolean ok, boolean converted, String message) {
            this.ok = ok;
            this.converted = converted;
            this.message = message;
        }
    }

    /** Callback 在主线程回调兼容处理结果；需要转码时先通过 onConverting 提示进度。 */
    public interface Callback {
        void onResult(Result result);

        default void onConverting() {
        }
    }

    private WallpaperVideoCompat() {
    }

    /** canPlay 先判断编码是否通用，再用静音原生播放器探测文件是否可直接播放。 */
    public static boolean canPlay(File file) {
        if (file == null || !file.isFile() || file.length() == 0) return false;
        if (!isCodecFriendly(file)) return false;
        MediaPlayer mp = new MediaPlayer();
        CountDownLatch latch = new CountDownLatch(1);
        boolean[] ok = new boolean[]{false};
        try {
            mp.setDataSource(file.getAbsolutePath());
            mp.setVolume(0f, 0f);
            mp.setOnPreparedListener(media -> {
                ok[0] = true;
                latch.countDown();
            });
            mp.setOnErrorListener((media, what, extra) -> {
                latch.countDown();
                return true;
            });
            mp.prepareAsync();
            latch.await(PROBE_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "probe video failed", e);
        } finally {
            try {
                mp.release();
            } catch (Exception ignored) {
            }
        }
        return ok[0];
    }

    /** isCodecFriendly 只放行 H.264 视频 + AAC/无音频 + 1920 以内，其余一律转码成通用格式。 */
    private static boolean isCodecFriendly(File file) {
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(file.getAbsolutePath());
            boolean hasVideo = false;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null) continue;
                if (mime.startsWith("video/")) {
                    hasVideo = true;
                    if (!"video/avc".equalsIgnoreCase(mime)) return false;
                    int w = f.getInteger(MediaFormat.KEY_WIDTH);
                    int h = f.getInteger(MediaFormat.KEY_HEIGHT);
                    if (Math.max(w, h) > 1920) return false;
                } else if (mime.startsWith("audio/")) {
                    if (!"audio/mp4a-latm".equalsIgnoreCase(mime)) return false;
                }
            }
            return hasVideo;
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "read video tracks failed", e);
            return false;
        } finally {
            try {
                ex.release();
            } catch (Exception ignored) {
            }
        }
    }

    /** ensureCompatible 异步检查并在必要时转码，成功后替换当前壁纸视频并通知调用方。 */
    public static void ensureCompatible(Context ctx, File file, Callback callback) {
        ensureCompatible(ctx, file, false, callback);
    }

    /** ensureCompatible 支持 forceTranscode：播放已明确失败时跳过探测直接转码。 */
    public static void ensureCompatible(Context ctx, File file, boolean forceTranscode, Callback callback) {
        if (file == null || !file.isFile()) {
            notifyResult(callback, new Result(false, false, "视频文件不存在"));
            return;
        }
        if (!forceTranscode && canPlay(file)) {
            notifyResult(callback, new Result(true, false, ""));
            return;
        }
        if (callback != null) {
            new Handler(Looper.getMainLooper()).post(callback::onConverting);
        }
        new Thread(() -> {
            File dir = WallpaperPrefs.dir(ctx);
            File out = new File(dir, "video_compat.mp4");
            if (out.exists()) out.delete();
            boolean done = false;
            try {
                done = transcode(file, out) && out.isFile() && out.length() > 1024;
            } catch (Exception e) {
                android.util.Log.w("XianyuWallpaper", "transcode video wallpaper failed", e);
            }
            if (!done) {
                if (out.exists()) out.delete();
                notifyResult(callback, new Result(false, false,
                        "这个视频的编码当前手机不支持，请换 H.264 编码的 mp4 再试"));
                return;
            }
            // 仅保留统一文件名，避免旧 webm / 旧 mp4 抢占 videoFile() 的查找顺序。
            for (String name : new String[]{"video.mp4", "video.webm"}) {
                File old = new File(dir, name);
                if (!name.equals("video_compat.mp4") && old.exists()) old.delete();
            }
            File finalFile = new File(dir, "video.mp4");
            if (!out.renameTo(finalFile)) {
                notifyResult(callback, new Result(false, false, "转换后的视频保存失败"));
                return;
            }
            WallpaperPrefs.Config c = WallpaperPrefs.load(ctx);
            c.enabled = true;
            c.media = "video";
            c.version++;
            WallpaperPrefs.save(ctx, c);
            notifyResult(callback, new Result(true, true, "已自动转成兼容格式并应用"));
        }, "xianyu-wallpaper-compat").start();
    }

    /** notifyResult 保证回调始终落在主线程。 */
    private static void notifyResult(Callback callback, Result result) {
        if (callback == null) return;
        new Handler(Looper.getMainLooper()).post(() -> callback.onResult(result));
    }

    /** transcode 用 MediaCodec 解码原视频、编码为通用 AVC 并去掉音频轨。 */
    public static boolean transcode(File src, File dst) {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec decoder = null;
        MediaCodec encoder = null;
        MediaMuxer muxer = null;
        long startAt = System.currentTimeMillis();
        try {
            extractor.setDataSource(src.getAbsolutePath());
            int videoTrack = -1;
            MediaFormat srcFormat = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("video/")) {
                    videoTrack = i;
                    srcFormat = f;
                    break;
                }
            }
            if (videoTrack < 0 || srcFormat == null) return false;
            extractor.selectTrack(videoTrack);

            int sw = Math.max(2, srcFormat.getInteger(MediaFormat.KEY_WIDTH));
            int sh = Math.max(2, srcFormat.getInteger(MediaFormat.KEY_HEIGHT));
            double scale = Math.min(1.0, (double) MAX_EDGE / Math.max(sw, sh));
            int ow = alignEven(Math.max(2, (int) (sw * scale)));
            int oh = alignEven(Math.max(2, (int) (sh * scale)));

            String srcMime = srcFormat.getString(MediaFormat.KEY_MIME);
            decoder = MediaCodec.createDecoderByType(srcMime);

            MediaFormat encFormat = MediaFormat.createVideoFormat("video/avc", ow, oh);
            encFormat.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            encFormat.setInteger(MediaFormat.KEY_BIT_RATE, Math.min(2_000_000, Math.max(600_000, ow * oh * 2)));
            encFormat.setInteger(MediaFormat.KEY_FRAME_RATE, 30);
            encFormat.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
            encoder = MediaCodec.createEncoderByType("video/avc");
            try {
                encFormat.setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
                encFormat.setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel31);
                encoder.configure(encFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            } catch (Exception profileError) {
                // 部分机型编码器不支持 Baseline / Level 3.1，去掉 profile 约束再试。
                releaseCodec(encoder);
                encFormat = MediaFormat.createVideoFormat("video/avc", ow, oh);
                encFormat.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                        MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                encFormat.setInteger(MediaFormat.KEY_BIT_RATE,
                        Math.min(2_000_000, Math.max(600_000, ow * oh * 2)));
                encFormat.setInteger(MediaFormat.KEY_FRAME_RATE, 30);
                encFormat.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
                encoder = MediaCodec.createEncoderByType("video/avc");
                encoder.configure(encFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            }
            Surface inputSurface = encoder.createInputSurface();
            decoder.configure(srcFormat, inputSurface, null, 0);
            decoder.start();
            encoder.start();

            muxer = new MediaMuxer(dst.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            int trackIndex = -1;
            boolean muxerStarted = false;
            boolean inputDone = false;
            boolean outputDone = false;
            boolean signaled = false;
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

            while (!outputDone && System.currentTimeMillis() - startAt < TRANSCODE_TIMEOUT_MS) {
                if (!inputDone) {
                    int inIndex = decoder.dequeueInputBuffer(5000);
                    if (inIndex >= 0) {
                        ByteBuffer in = decoder.getInputBuffer(inIndex);
                        int size = extractor.readSampleData(in, 0);
                        if (size < 0) {
                            decoder.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            long pts = extractor.getSampleTime();
                            decoder.queueInputBuffer(inIndex, 0, size, pts, extractor.getSampleFlags());
                            extractor.advance();
                        }
                    }
                }
                int decIndex = decoder.dequeueOutputBuffer(info, 5000);
                if (decIndex >= 0) {
                    boolean eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    decoder.releaseOutputBuffer(decIndex, true);
                    if (eos && !signaled) {
                        encoder.signalEndOfInputStream();
                        signaled = true;
                    }
                }
                int encIndex = encoder.dequeueOutputBuffer(info, 5000);
                if (encIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    if (muxerStarted) return false;
                    trackIndex = muxer.addTrack(encoder.getOutputFormat());
                    muxer.start();
                    muxerStarted = true;
                } else if (encIndex >= 0) {
                    ByteBuffer out = encoder.getOutputBuffer(encIndex);
                    if (muxerStarted && out != null && info.size > 0
                            && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        out.position(info.offset);
                        out.limit(info.offset + info.size);
                        muxer.writeSampleData(trackIndex, out, info);
                    }
                    encoder.releaseOutputBuffer(encIndex, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                }
            }
            if (!outputDone || !muxerStarted) return false;
            // 必须 stop 才会把 moov 索引写入文件末尾，否则 mp4 无法播放。
            muxer.stop();
            return true;
        } catch (Exception e) {
            android.util.Log.w("XianyuWallpaper", "transcode video failed", e);
            return false;
        } finally {
            try {
                extractor.release();
            } catch (Exception ignored) {
            }
            releaseCodec(decoder);
            releaseCodec(encoder);
            if (muxer != null) {
                try {
                    muxer.release();
                } catch (Exception ignored) {
                }
            }
        }
    }

    /** releaseCodec 安全停止并释放编解码器。 */
    private static void releaseCodec(MediaCodec codec) {
        if (codec == null) return;
        try {
            codec.stop();
        } catch (Exception ignored) {
        }
        try {
            codec.release();
        } catch (Exception ignored) {
        }
    }

    /** alignEven 将边长对齐到偶数，满足 AVC 编码要求。 */
    private static int alignEven(int v) {
        return v % 2 == 0 ? v : v + 1;
    }
}
