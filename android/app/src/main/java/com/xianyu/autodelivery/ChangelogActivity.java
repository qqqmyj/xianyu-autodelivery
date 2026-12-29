package com.xianyu.autodelivery;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** 版本更新说明：按版本倒序列出独立版 App 历次新增与修复内容。 */
public class ChangelogActivity extends Activity {

    private static final String[][] VERSIONS = {
            {"v1.1.48", "versionCode 54 · 2026-12-29",
                    "· 修复深色主题下商品卡片左上角价格签看不清：价格签改为恒白文字 + 更深的半透明底色，浅色/深色主题都清晰\n"
                    + "· 价格签字号略微放大并加粗，同步修复发布商品图顶部条在深色主题下变黑字的问题"},
            {"v1.1.47", "versionCode 53 · 2026-12-29",
                    "· 修正求小红花时机：闲鱼官方求花卡片在卖家确认发货后即可推送，不必等买家确认收货\n"
                    + "· 打开「自动求小红花」后，发货成功立即推送官方求赠卡片；同一订单只求一次，确认收货后不会重复\n"
                    + "· 「额外发一条文字提醒」改为默认关闭，避免与官方求花卡片重复打扰；需要时可在自动任务里开启并自定义文案"},
            {"v1.1.46", "versionCode 52 · 2026-12-29",
                    "· 修复「账号自动任务」弹窗点保存没有反馈：按下立即提示「正在保存…」，保存中显示「保存中…」\n"
                    + "· 保存成功后显示「已保存」绿色提示并自动关闭弹窗，账号卡片同步更新求花标签；失败时错误提示与「重试」直接显示在保存按钮上方\n"
                    + "· 开启自动评价但好评文案为空时，点击保存会明确提示先填写文案"},
            {"v1.1.45", "versionCode 51 · 2026-12-29",
                    "· 发货成功后立即求赠小红花：自动在买家会话发一条求花提醒，买家确认收货后再自动推送官方求赠卡片，同一订单各执行一次\n"
                    + "· 求花提醒可关闭，并支持自定义文案；入口：账号管理 → 自动任务 → 自动求小红花\n"
                    + "· 说明：闲鱼官方求花卡片仅支持已确认收货订单，因此拆成「发货后提醒 + 确认收货后推卡片」两步自动衔接"},
            {"v1.1.44", "versionCode 50 · 2026-12-29",
                    "· 新增「自动求小红花」：买家确认收货后自动向买家推送求赠小红花卡片，同一订单只求一次，不重复打扰\n"
                    + "· 入口：账号列表 → 点账号「自动任务」→ 打开「自动求小红花」开关，也可点「立即求花」补求已完成订单\n"
                    + "· 支持令牌自动刷新、Cookie 轮换写回、失败退避重试与风控阻断；签名不变，覆盖安装保留全部数据"},
            {"v1.1.43", "versionCode 49 · 2026-12-29",
                    "· 更换 App 图标为「戴墨镜点赞的小黄太阳」，抠图去白底并适配各分辨率与 Android 自适应图标\n"
                    + "· 其余功能不变，覆盖安装保留全部账号、订单、卡密、规则与壁纸"},
            {"v1.1.42", "versionCode 48 · 2026-12-29",
                    "· 源码已开源到 GitHub（qqqmyj/xianyu-autodelivery），并新增「检测更新」功能，直接对接本项目 GitHub Releases\n"
                    + "· 入口：「工具 → 更多设置与工具 → 检测更新」，或「更新说明」页顶部的「检测更新」按钮；发现新版本可一键下载并安装 APK\n"
                    + "· 已是最新时提示当前版本号；网络异常可跳转 GitHub 发布页手动下载"},
            {"v1.1.41", "versionCode 47 · 2026-12-29",
                    "· 彻底去掉按下按钮时套在按钮外的圆角描边高亮框、高亮底色与缩放效果，只保留刷新类操作的文字轻提示\n"
                    + "· 底部卡片菜单与底部导航选中胶囊保持原有样式不变"},
            {"v1.1.40", "versionCode 46 · 2026-12-29",
                    "· 原生底部卡片菜单（「工具 / 备份 / 更多功能」）恢复原样：不再给菜单项加缩放与加深底色，点按时整层菜单也不再跟着缩放\n"
                    + "· 其余按钮、列表项的点击反馈与底部导航选中胶囊保持不变"},
            {"v1.1.39", "versionCode 45 · 2026-12-29",
                    "· 底部导航恢复选中项的胶囊高亮，仅去掉点按瞬间的缩放与高亮反馈效果\n"
                    + "· 顶部与页面内其他按钮的点击反馈保持不变"},
            {"v1.1.38", "versionCode 44 · 2026-12-29",
                    "· 移除底部导航选中项的灰色胶囊底色与按压高亮，选中状态仅用文字加粗和深浅对比区分，界面更清爽\n"
                    + "· 顶部与页面内其他按钮的点击反馈保持不变"},
            {"v1.1.37", "versionCode 43 · 2026-12-29",
                    "· 顶部「工具 / 备份 / 刷新」及全部原生按钮按下反馈加强：圆角高亮底 + 轻微缩放（v1.1.41 已按需求去掉高亮框与缩放）\n"
                    + "· 顶部「刷新」点击弹「正在刷新…」，页面加载完成弹「已刷新」，失败给出提示\n"
                    + "· 全站刷新入口排查补齐：今日看板、服务日志、发货明细同步、商品库存「重新加载」、卡密售出「重试」均补上即时反馈"},
            {"v1.1.36", "versionCode 42 · 2026-12-29",
                    "· 刷新反馈补齐：聊天会话、自动化规则、账号昵称头像、本地订单四处刷新按下即提示「正在刷新…」，完成后提示「已更新」，失败给出错误提示\n"
                    + "· 账号刷新失败不再弹系统原生 alert，改为统一轻提示\n"
                    + "· 触屏按压反馈加强：小图标按钮按下叠加品牌色高亮与更明显缩放，深色模式同样清晰可见"},
            {"v1.1.35", "versionCode 41 · 2026-12-29",
                    "· 全站按钮排查补齐：原生「今日看板 / 发货明细 / 防坑 / 日志 / 快捷短语 / 更新说明」所有按钮、订单行与复制项统一加按下反馈\n"
                    + "· 深色模式反馈加强：按钮按下时提亮并带柔和外发光，搜索框与输入框聚焦光环更醒目，避免暗色底上看不出反馈\n"
                    + "· 原生页面按钮按压底色加深并加轻微缩放，主界面与二级页手感一致（工具菜单样式未改）"},
            {"v1.1.34", "versionCode 40 · 2026-12-29",
                    "· 全站统一点击反馈：按钮与列表项按下即时轻微缩放与变淡，松开平滑回弹，去掉安卓默认蓝色闪块（原生工具菜单保持原有样式）\n"
                    + "· 所有搜索框与输入框聚焦时边框高亮、出现柔和光环，左侧放大镜同步高亮放大\n"
                    + "· 聊天页刷新会话图标点击后旋转提示进度；顶部「工具 / 备份 / 刷新」增加按下反馈，「刷新」弹出提示"},
            {"v1.1.33", "versionCode 39 · 2026-12-29",
                    "· 交易自动化页面布局优化：搜索与两个筛选框紧凑排布，统计卡改为两列简表，分页栏收成一行\n"
                    + "· 规则卡片标题完整显示，编辑 / 禁用 / 删除三个按钮等宽整齐排列\n"
                    + "· 新建自动化规则弹窗修复浅色模式下深浅色块割裂，类型选择改为紧凑两列，保存按钮不再换行"},
            {"v1.1.32", "versionCode 38 · 2026-12-29",
                    "· 新增「自定义壁纸」：从「更多功能 → 自定义壁纸」上传相册图片作为后台壁纸，可实时调节壁纸透明度、背景模糊、暗化遮罩、卡片不透明度、填充方式（覆盖 / 适应 / 平铺）与生效外观（浅色 / 深色 / 两者）\n"
                    + "· 壁纸图片与参数保存在本机，随「一键备份配置 / 一键恢复配置」一起迁移；支持更换、移除与一键恢复默认参数"},
            {"v1.1.31", "versionCode 37 · 2026-12-29",
                    "· 移动端整体布局美化：统一收紧页面标题/说明与区块间距，卡片改用更柔和的圆角与细边框\n"
                    + "· 账号管理三张统计卡改为一行三列紧凑概览，首屏直接看到账号；库存、规则页操作按钮与分类标签改为整齐等宽排布\n"
                    + "· 底部导航改为轻量图标胶囊高亮、降低占用高度；聊天会话行更紧凑，一屏可见更多会话"},
            {"v1.1.30", "versionCode 36 · 2026-12-29",
                    "· 管理员新密码最短长度由 8 位放宽到 5 位，可直接改成「admin」等 5 位密码；首次设置密码同样适用\n"
                    + "· 改密后仍自动同步本机记住的凭据与原生服务，不会出现 401"},
            {"v1.1.29", "versionCode 35 · 2026-12-29",
                    "· 「更多功能」抽屉新增「修改登录密码」入口：输入当前密码与新密码（至少 8 位）即可修改后台管理员密码\n"
                    + "· 改密成功后自动更新本机记住的凭据并同步原生服务，后台与「工具 / 发货明细 / 看板」同步生效，不会 401"},
            {"v1.1.28", "versionCode 34 · 2026-12-29",
                    "· 「退出登录」改为低调小字并增加二次确认，彻底避免误点；确认弹窗可选「同时清除本机记住的账号密码」\n"
                    + "· 登录页新增「记住本机账号密码」开关（默认开启，仅存本机）：退出后自动填好凭据免手输，并同步给原生服务避免改密后 401"},
            {"v1.1.27", "versionCode 33 · 2026-12-29",
                    "· 修复「发货明细」订单时间比「订单管理」慢 8 小时的问题：后端 UTC 时间统一转换为手机本地时间，「仅今日」筛选同步按本地日期计算\n"
                    + "· 订单号改为完整显示，便于与「订单管理」逐单核对；列表取数上限提高到 200 条\n"
                    + "· 同步结果说明更清晰：显示本地订单总数，并说明实时新单已在本地、不重复计入「新增」"},
            {"v1.1.26", "versionCode 32 · 2026-12-29",
                    "· 彻底修复「发货明细」点「同步」没反应、没有同步订单：移除进入页面自动发起的静默同步，点击同步立即发起后台任务并接管旧任务\n"
                    + "· 同步过程显示等待秒数与按钮状态，订单按页增量入库时自动刷新列表；完成后明确提示新增订单数或失败原因"},
            {"v1.1.25", "versionCode 31 · 2026-12-29",
                    "· 修复「发货明细」点同步只提示「订单同步正在进行」、长时间无反馈的问题：显示等待秒数、点同步立即刷新本地订单，并续接未完成的任务而不是重复创建\n"
                    + "· 补强跟随系统深色模式检测：兼容部分定制机型不向 App 下发夜间配置的情况"},

            {"v1.1.24", "versionCode 30 · 2026-12-29",
                    "· 修复深色模式下「发货明细」等页面弹窗白底浅字、复制按钮几乎看不清的问题\n"
                    + "· 深色模式统一使用深底浅字弹窗，并调轻背景遮罩，弹窗打开时订单列表仍可辨认"},

            {"v1.1.23", "versionCode 29 · 2026-12-29",
                    "· 修复深色模式下「✓ 自动发货」等蓝色徽章变成深蓝底黑字、看不清的问题\n"
                    + "· 同步修正订单标签、规则标签、账号卡片等所有蓝色浅底文字的深色配色，统一为亮蓝字"},

            {"v1.1.22", "versionCode 28 · 2026-12-29",
                    "· 进一步修复「跟随系统」仍显示白色后台的问题：页面主题改由原生直接解析并写入，不再受旧主题缓存或 WebView 配色查询影响\n"
                    + "· 增加每 3 秒的系统深色模式校验兜底，部分机型不回调系统配置变化时也能自动切到深色 / 浅色\n"
                    + "· 若之前手动固定过浅色 / 深色，请在「工具 → 外观主题」选回「跟随系统」"},

            {"v1.1.21", "versionCode 27 · 2026-12-29",
                    "· 修复「跟随系统」时手机切深色 / 浅色后内置后台不跟着切换的问题：网页主题改为直接以系统夜间模式为准，不再依赖部分机型不同步的 WebView 配色查询\n"
                    + "· 系统深色模式切换时后台与原生页实时同步，不再需要手动刷新或重开 App\n"
                    + "· 后台「更多」抽屉里切换主题也会同步回原生菜单；若此前手动固定过浅色 / 深色，请在「工具 → 外观主题」选回「跟随系统」"},

            {"v1.1.20", "versionCode 26 · 2026-12-29",
                    "· 修复夜间 / 深色主题下菜单条目文字显示为纯黑、看不清的问题：主标题、副标题与箭头均显式使用主题文字色\n"
                    + "· 调轻菜单遮罩并加卡片阴影，避免打开菜单时把背后的后台页面文字压得过暗\n"
                    + "· 顺手修正话术模板与发货明细中两处固定深色文字，深色主题下对比度更清晰"},

            {"v1.1.19", "versionCode 25 · 2026-12-29",
                    "· 修复内置后台「更多功能 → 退出登录」失效：退出后刷新又自动进入登录态的问题，现在退出会保持登录页，需重新输入密码才会进入\n"
                    + "· 修复「发货明细」点订单后弹窗只有「取消」、看不到复制选项的问题，改为直接显示「复制订单号 / 复制买家 ID / 复制整条信息」三个按钮"},

            {"v1.1.18", "versionCode 24 · 2026-12-29",
                    "· 修复每次点「工具」「备份」时屏幕闪一下的问题：菜单视图改为启动时预热、常驻复用，打开时只更新内容并切换显隐，不再反复创建销毁 WebView"},

            {"v1.1.17", "versionCode 23 · 2026-12-29",
                    "· 修复数据库 xianyu_data.db 长期挂机膨胀到数 GB、导致备份包同样巨大的问题：拦截诊断表无限增长并在启动时自动压缩数据库文件\n"
                    + "· WebSocket 原始报文诊断记录保留期由 7 天缩短为 6 小时，并限制最多保留最新 1000 条、每 10 分钟自动裁剪；同时清理过期的审计与调度日志\n"
                    + "· 首次启动会自动把旧的大数据库瘦身（账号、订单、卡密、规则与聊天记录完整保留），期间状态栏显示清理提示，不会被误判为离线"},

            {"v1.1.16", "versionCode 22 · 2026-12-29",
                    "· 移除每 24 小时自动备份功能，只保留手动「备份 → 一键备份配置 / 一键恢复配置」，避免自动生成大体积备份包占用手机存储\n"
                    + "· 手动备份在 App 内的分享缓存由保留最近 2 份改为只保留最近 1 份"},

            {"v1.1.15", "versionCode 21 · 2026-12-29",
                    "· 修复一键备份 / 恢复期间偶尔露出「网页无法打开 ERR_CONNECTION_REFUSED」错误页的问题：维护遮罩不会再被网页加载回调、点按或「刷新」误关，期间顶部按钮会提示等待\n"
                    + "· 备份写入系统「下载」目录失败时自动降级到 App 专属下载目录或分享缓存，不再让整个备份失败；失败原因也更清晰\n"
                    + "· 等待本地服务真正停止后再打包，维护窗口延长，避免自动备份与手动备份并发"},

            {"v1.1.14", "versionCode 20 · 2026-12-29",
                    "· 「发货明细」不再只是本地订单快照：进入页面会自动向闲鱼同步最新订单，右上角「同步」按钮也会真正拉取新订单并刷新列表，同步结果会显示在说明行\n"
                    + "· 移除「工具 → 更多设置与工具 → 本地服务登录密码」入口，菜单更简洁"},

            {"v1.1.13", "versionCode 19 · 2026-12-29",
                    "· 删除「工具」菜单里与后台下方栏目重复的「快捷直达后台页面」入口\n"
                    + "· 修复备份 / 恢复配置时短暂出现「网页无法打开 ERR_CONNECTION_REFUSED」与红色「本地服务未响应」的问题：维护期间全程显示友好提示，等本地服务恢复并重新加载后台后再弹结果；服务意外重启后也会自动重载页面\n"
                    + "· 发货库存（卡密）列表在手机上改为卡片式展示，解决窄屏下表头竖排、内容与开关挤在一起的问题"},

            {"v1.1.12", "versionCode 18 · 2026-12-29",
                    "· 「发货明细」订单状态全面中文化：待发货 / 已发货 / 已完成 / 已取消 / 已关闭 / 已付款 / 待付款 / 退款中 / 已退款 / 发货失败，不再显示 pending_ship 等英文原文\n"
                    + "· 内置网页关闭 HTTP 缓存，避免覆盖安装后后台仍显示旧的版本信息"},

            {"v1.1.11", "versionCode 17 · 2026-12-29",
                    "· 去掉「关于」弹窗内重复的「更新说明」入口：现在统一从「工具 → 更多设置与工具 → 更新说明」进入，关于页只保留作者联系方式与开源许可\n"
                    + "· 修复内置后台「更多功能 → 运行版本」显示 dev / unknown 的问题：重新编译内核并注入正式版本信息，现在显示 v1.1.11 / android-arm64"},

            {"v1.1.10", "versionCode 16 · 2026-12-29",
                    "· 顶部栏精简为「工具、备份、刷新」，「关于」移入「工具 → 更多设置与工具 → 关于 · 独立版」，顶部更清爽\n"
                    + "· 保留作者闲鱼号「爱哭小鬼」、更新说明与开源许可入口"},

            {"v1.1.9", "versionCode 15 · 2026-12-29",
                    "· 彻底解决部分机型卡片菜单只剩标题、下方一片纯色的问题：菜单改用与内置管理后台相同的网页渲染引擎（WebView + HTML/CSS）绘制，不再受安卓原生弹窗与自定义视图测量影响\n"
                    + "· 保留彩色徽章、主副标题、状态标签与分隔线，长列表可滚动；点遮罩、点「✕ / 取消」或按返回键关闭"},

            {"v1.1.8", "versionCode 14 · 2026-12-29",
                    "· 尝试修复卡片菜单空白：改为覆盖层平铺菜单行（部分机型仍被系统拉伸为纯色，已在 v1.1.9 改用网页渲染）"},

            {"v1.1.7", "versionCode 13 · 2026-12-29",
                    "· 尝试修复 v1.1.6 卡片菜单空白：改用固定高度原生列表与底部 Dialog（部分机型仍空白，已在 v1.1.8 彻底重写）"},

            {"v1.1.6", "versionCode 12 · 2026-12-29",
                    "· 界面美化：工具、更多设置、备份、快捷直达、挂机设置、外观主题、紧急暂停、关于等弹窗全部换成卡片式菜单\n"
                    + "· 每个菜单项带彩色徽章、主副标题与分隔线，字号更紧凑，支持浅色 / 深色主题\n"
                    + "· 挂机设置直接显示各项「开 / 关」状态标签，「关于」自动显示当前版本号"},

            {"v1.1.5", "versionCode 11 · 2026-12-29",
                    "· 修复「发货防坑自检」等新功能报「登录本地服务失败(401)：用户名或密码错误」：优先复用你在内置后台已登录的会话，并自动兼容两种内置密码；即使改过后台密码也不会再 401\n"
                    + "· 新增「本地服务登录密码」设置入口（工具 → 更多设置与工具），可手动填写改过后的 admin 密码并即时验证\n"
                    + "· 修复桌面小组件：在线状态与今日统计现在每 5 秒同步一次，不再长期停在「离线」；小组件右上角新增「重启」快捷按钮\n"
                    + "· 小组件离报文案改为「本地服务未响应」，与通知栏一致；最小高度调大避免文字被裁切"},

            {"v1.1.4", "versionCode 10 · 2026-12-29",
                    "· 修复通知栏长期卡在「离线 · 正在自动重连」的问题：监控线程曾在内核正常运行时被阻塞，导致在线状态、今日订单、异常提醒与小组件都不再刷新\n"
                    + "· 新增进程僵死保护：内核存活但 30 秒内本地健康检查无响应时自动强杀重启\n"
                    + "· 区分「手机网络」与「本地服务」：离线文案改为「本地服务未响应 · 正在自动重启…」，健康探测超时放宽到 1 秒\n"
                    + "· 修复 App 内置管理员密码与内核启动参数不一致的问题，看板 / 异常告警 / 紧急暂停取数恢复正常"},

            {"v1.1.3", "versionCode 9 · 2026-12-29",
                    "【发货防坑】\n"
                            + "· 新增「发货防坑自检」：自动扫描确认发货凭证、发货模板与常用话术里的外链/网盘词，标出易触发 HIT_SENSITIVE_WORD 的风险\n"
                            + "· 一键把所有账号的确认发货凭证改为「固定文字」，可自定义凭证内容\n"
                            + "【挂机稳定】\n"
                            + "· 新增「防杀后台设置」：按手机品牌给出设置指引，一键跳转省电白名单 / 电池优化列表 / 应用详情\n"
                            + "· 连续 3 次拉起服务失败后停止自动重试并强提醒，避免无限重启耗电；手动打开 App 即重置\n"
                            + "· 每 6 小时检查存储空间与日志占用，空间不足提醒、旧轮转日志超限自动清理\n"
                            + "【明细与快捷入口】\n"
                            + "· 新增「发货明细」：查看最近订单的订单号、金额、状态与时间，支持全部 / 仅今日 / 仅异常筛选和一键复制订单号\n"
                            + "· 新增「快捷直达后台页面」：一键跳到聊天、订单、发货规则、卡密、账号\n"
                            + "· 新增外观主题：跟随系统 / 浅色 / 深色，原生页面与内置后台同步\n"
                            + "【备份安全与诊断】\n"
                            + "· 恢复配置前自动把当前配置留一份快照到「下载」目录，快照失败则取消恢复\n"
                            + "· 安全锁新增「切到后台立即锁定」开关\n"
                            + "· 新增「导出诊断包」：打包版本、机型、运行状态与最近日志（不含账号 Cookie 与密码），可直接发给作者排查"},

            {"v1.1.2", "versionCode 8 · 2026-12-29",
                    "· 顶部栏「关于」与「工具」调换位置，关于入口更顺手\n"
                            + "· 新增本「更新说明」页面，可从「关于」或「工具」进入，随时查看各版本更新了什么"},

            {"v1.1.1", "versionCode 7 · 2026-12-29",
                    "· 修复聊天页顶部「浏览器提醒」铃铛开关点不动（网页通知接口在安卓 WebView 中不可用）\n"
                            + "· 该开关已桥接到 App 原生通知：打开后收到买家新消息会直接弹系统通知，点通知回到 App\n"
                            + "· 系统通知管理里新增「新消息提醒」渠道，可单独开关；夜间按免打扰设置静默"},

            {"v1.1.0", "versionCode 6 · 2026-12-29",
                    "【异常告警包】\n"
                            + "· 发货失败、命中敏感词、待处理订单、账号掉线时弹系统通知（响铃+震动），同一异常只提醒一次，处理后自动消失\n"
                            + "· 顶部状态行下方新增异常/暂停提示条，点击直达看板\n"
                            + "· 异常可按后端允许的方式「重试 / 继续 / 忽略」，带二次确认防重复发货\n"
                            + "· 紧急暂停：一键暂停所有账号 30 分钟 / 2 小时 / 24 小时，也可立即恢复；积压订单恢复后继续\n"
                            + "【挂机三件套】\n"
                            + "· 防杀后台：CPU 休眠锁 + 每 15 分钟巡检自动拉起 + 每天凌晨 4 点自动重启；服务被杀会发提醒\n"
                            + "· 通知栏常驻按钮：暂停 1 小时 / 恢复发货、日志、重启；常驻通知带今日订单数和金额\n"
                            + "· 桌面小组件显示在线状态、今日单量金额与异常数；长按图标新增日志、看板、话术快捷方式\n"
                            + "【看板与提醒】\n"
                            + "· 今日看板：今日订单 / 金额 / 待处理异常 + 近 7 天成交金额柱状图 + 异常列表\n"
                            + "· 卡密类库存剩余 ≤ 5 条时提醒补货，补货后自动取消\n"
                            + "【细节增强】\n"
                            + "· 备份后可一键分享到微信 / QQ；恢复时可直接选微信、QQ 收到的 zip\n"
                            + "· 安全锁：4~6 位数字密码，支持改用系统指纹/锁屏密码解锁\n"
                            + "· 夜间免打扰（0:00–7:00 只静默提醒）；挂机设置集中提供夜间静默、每日重启、CPU 唤醒、库存提醒 4 个开关\n"
                            + "· 日志页新增「全部 / 只看异常」筛选；日志超 5MB 轮转、超过 7 天自动清理"},

            {"v1.0.4", "versionCode 5 · 2026-12-28",
                    "· 顶部常驻显示「作者闲鱼：爱哭小鬼」\n"
                            + "· 一键备份配置 / 一键恢复配置（打包账号、库存、规则与密钥，恢复带回滚；备份菜单不含「关于」）\n"
                            + "· 服务日志查看 / 复制 / 一键重启\n"
                            + "· 每 24 小时自动备份一次，保留最近 7 份\n"
                            + "· 通知栏与顶部状态行显示在线状态、今日订单数\n"
                            + "· 常用话术一键复制 / 编辑"},

            {"v1.0.1 ~ v1.0.3", "versionCode 2~4 · 2026-12-28",
                    "· 独立版早期迭代：补齐作者联系方式、后台保活、证书与本地网络适配、配置持久化等基础稳定性"},

            {"v1.0.0", "versionCode 1 · 2026-12-28",
                    "· 首个独立 APK，不再依赖 Termux：内置 ARM64 原生服务 + Web 管理后台（127.0.0.1:59188）\n"
                            + "· 前景服务常驻通知、开机自启、自动登录本地管理后台\n"
                            + "· 与后续版本同一签名、同一包名，覆盖安装不清除配置"}
    };

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeUtil.bg(this));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), 0, dp(12), 0);
        bar.setBackgroundColor(Color.parseColor("#0F172A"));

        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.parseColor("#38BDF8"));
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        back.setPadding(dp(8), dp(12), dp(12), dp(12));
        back.setOnClickListener(v -> finish());
        bar.addView(back);

        TextView title = new TextView(this);
        title.setText("更新说明 · 版本历史");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setTypeface(null, Typeface.BOLD);
        bar.addView(title);
        root.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        ScrollView scroll = new ScrollView(this);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(14), dp(14), dp(14), dp(30));

        LinearLayout checkCard = new LinearLayout(this);
        checkCard.setOrientation(LinearLayout.HORIZONTAL);
        checkCard.setBackgroundColor(ThemeUtil.card(this));
        checkCard.setPadding(dp(14), dp(13), dp(14), dp(13));
        checkCard.setClickable(true);
        LinearLayout.LayoutParams checkLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        checkLp.bottomMargin = dp(10);
        TextView checkBtn = new TextView(this);
        checkBtn.setText("检测更新 · 对接 GitHub 获取最新版");
        checkBtn.setTextColor(Color.parseColor(ThemeUtil.isDark(this) ? "#38BDF8" : "#0284C7"));
        checkBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        checkBtn.setTypeface(null, Typeface.BOLD);
        checkCard.addView(checkBtn);
        checkCard.setOnClickListener(v -> UpdateChecker.check(this));
        list.addView(checkCard, checkLp);

        for (String[] v : VERSIONS) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setBackgroundColor(ThemeUtil.card(this));
            card.setPadding(dp(14), dp(12), dp(14), dp(12));
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            cp.bottomMargin = dp(10);

            TextView head = new TextView(this);
            head.setText(v[0] + "   " + v[1]);
            head.setTextColor(Color.parseColor(ThemeUtil.isDark(this) ? "#38BDF8" : "#0284C7"));
            head.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            head.setTypeface(null, Typeface.BOLD);
            card.addView(head);

            TextView body = new TextView(this);
            body.setText(v[2]);
            body.setTextColor(ThemeUtil.text(this));
            body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            body.setLineSpacing(dp(3), 1f);
            body.setPadding(0, dp(8), 0, 0);
            card.addView(body);

            list.addView(card, cp);
        }

        TextView foot = new TextView(this);
        foot.setText("作者闲鱼：爱哭小鬼\n所有版本使用同一签名，覆盖安装均保留配置");
        foot.setTextColor(ThemeUtil.muted(this));
        foot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        foot.setGravity(Gravity.CENTER);
        foot.setPadding(0, dp(6), 0, 0);
        list.addView(foot);

        scroll.addView(list);
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        PressFeedback.install(this);
    }
}
