import { teamInbox } from "./team/inbox.js";
import { sendBookReminders } from "./content/bookPreviewFlow.js";
import { runBookReturn, returnStatus } from "./content/bookReturn.js";
import { restyleReturn } from "./content/bookReturnEdit.js";
import { launchBooks } from "./content/bookCampaignStore.js";
import { sendCampaignReminders } from "./content/bookCampaign.js";
import { sendCampaignReport } from "./content/bookCampaignReport.js";
import { bookPreview } from "./content/bookPreview.js";
import {qualitySchedule,qualityCounts,sendQualityReport,previewQuality} from './support/quality.js';
import {MANAGER_REPORT_CRON,sendManagerReports,managerReportStatus,setManagerReportNames} from './support/managerReport.js';
import { spotStatus } from "./spot/archive.js";
import { sendQuestionReport } from './support/daily.js';
import { dowNotice, goalsNotice } from "./broadcast/dowNotice.js";
import { unpack as unpackNotice } from "./admin/videoKb.js";
import { approvedRelease, releasePreviewStatus, sendReleaseOwnerPreview } from "./content/ssproxReleasePreview.js";
import {FOLLOWUP_CRON,activateFollowup,followupStatus,sweepFollowup,resolveFollowupManagers,registerFollowupManagers} from './support/followup.js';
import {drainSupportNotices} from './support/conversation.js';
import {drainAnsweredSupportCards,reconcileAnsweredSupportCards} from './support/completion.js';
import {refreshPrivateSupportCards,preparePrivateReplyTest,labelPreviousAnswer} from './support/maintenance.js';
import { expertVideoStatus } from "./content/expertVideo.js";
import {businessStudentStatus} from './businessStudent/operations.js';
import {archiveInventory,upgradeRegisteredArchives,selfTestArchive,ARCHIVE_REQUIRED_UPDATES} from './studentImport/archiveOperations.js';
import {selfTestImport,selfTestGroupImport,importStatus} from './studentImport/selftest.js';
export {StudentImportSession} from './studentImport/session.js';
import {morningWatchdog,readMorningStatus} from './econ/watchdog.js';
import {businessDate,digestWindow} from './econ/dayClock.js';
import {readPreparedDigest} from './econ/preparedDigest.js';
import {prepareDailyDigest,buildDigest} from './econ/sender.js';
import { diagnoseBroadcast } from './broadcast/diagnose.js';
import { telegramAdapter } from './broadcast/adapter.js';
import { drainBroadcast, broadcastPending, ensureBroadcastSchema, BROADCAST_INTERVAL_MS, enableParallelBroadcast } from './broadcast/store.js';
import { checkChannelMembership } from "./channelMembership.js";
import { marketCloseNotice, MARKET_CLOSE_APPROVAL_FLAG, EARLY_CLOSE_DATE, EARLY_CLOSES, closeTimeInTehran } from "./econ/marketClosures.js";
import { memberFetch } from "./channelMembership.js";
import { LIVE_PAYLOAD, LIVE_START, LIVE_END, LIVE_TEXT, liveCampaignActive } from "./liveTradeCampaign.js";
import { getLinks as campaignLinks } from "./content/botLinks.js";
import { webhookCallback } from "grammy";
import { createBot } from "./bot.js";
import { syncFromN8n, readSyncState, readEventsRange, dayOffset } from "./econ/store.js";
import { etMinutesUntilNow } from "./econ/format.js";
import { filterByCurrencies, DEFAULT_CURRENCIES } from "./econ/currencies.js";
import { drainLeadOutbox } from "./crmSync.js";
import { handleMiniapp } from "./econ/miniapp.js";
// صفحه‌ی مینی‌اپ داخل باندل است، نه روی GitHub Pages. فایل ساخته می‌شود -
// scripts/build-econ-app.mjs می‌نویسدش و ورک‌فلوی econ-app.yml بررسی
// می‌کند که با منبع‌ها یکی مانده باشد.
import { ECON_APP_HTML } from "./econ/appHtml.js";
import { stats as cacheStats } from "./cache.js";
import { PUBLIC_COMMANDS } from "./commands/registry.js";
import { autoSyncIfSeedChanged } from "./ai/source.js";
import { askFaq } from "./ai/faq.js";
import { loadKb } from "./ai/kb.js";
import { handleAiApi, corsPreflight } from "./admin/aiApi.js";
import { isValidCrmSession } from "./admin/crmAuth.js";
import { importAll, importTable } from "./crm/importer.js";
import { handleCrmApi } from "./crm/panelApi.js";
import { crmSelfTest } from "./crm/selftest.js";
import { drainPendingBroadcasts } from "./crm/writes.js";
import { telegramSender } from "./crm/telegramSend.js";
import { ensureCrmSchema } from "./crm/schema.js";
import { recentLeads, deleteLeads, backfillBotAnswers } from "./crm/maintenance.js";
import { sendDailyReport, buildReport } from "./crm/report.js";
import { handleMentoringIntake } from "./intake/mentoringForm.js";
import { handlePaymentIntake } from "./intake/payment.js";
import { syncCrmMirror } from "./crm/mirror.js";
import { stripInstagramHandleOnce, setIntroP04CaptionOnce } from "./content/cleanup.js";
import { handleMirrorApi, mirrorPreflight } from "./crm/mirrorApi.js";
import { handlePhonesApi, phonesPreflight } from "./crm/phonesApi.js";
import {
  runDailyDigest,
  drainDailyDigest,
  runHolidayNotice,
  drainHolidayNotice,
  runAlertSweep,
  alertOpeningNow,
  runResultSweep,
  drainWeeklyGreeting,
  runWeeklyGreeting,
  drainNotice,
  runNotice,
  NOTICE_FLAG,
  greetTextFor,
  digestRef,
  tehranHhmm,
  tehranWeekday,
  GREET_FLAG,
  GREET_FORCE,
  pruneSentLog,
  senderStatus,
  batchProgress,
  SENDER_FLAG,
} from "./econ/sender.js";
import { readConfig, writeConfig } from "./content/channel.js";
import { NOTICES, NOTICE_DATES, noticeTextFor, noticeButtonFor, noticeForwardFor, parsePostLink } from "./content/notices.js";
import { OWNER_ID, OWNER_IDS } from "./owner.js";
import { inspectChat } from "./broadcast/recipient.js";
import {
  digestAudienceStats as greetAudienceStats,
  ensureSubscriberSchema,
  listPendingAudience,
  dayColumn,
  claimDay,
  unclaimDay,
} from "./econ/subscribers.js";
import {
  claimNext as certClaimNext,
  enqueueBatch as certEnqueueBatch,
  cancelBatch as certCancelBatch,
  batchStats as certBatchStats,
  finishJob as certFinishJob,
  countActive as certCountActive,
  ensureCertSchema,
} from "./certificate/store.js";
import {
  streamAsset as certStreamAsset,
  completeJob as certCompleteJob,
  failJob as certFailJob,
  sweepAndNotify as certSweep,
  sweepIfPending as certSweepIfPending,
  failLeftovers as certFailLeftovers,
} from "./certificate/service.js";
import {
  ingestHolidays,
  handleIngestPost,
  handleActualsPost,
  INGEST_FLAG,
  ingestEnabled,
} from "./econ/ingest.js";
import { EXPLAIN_FLAG, explainEnabled } from "./econ/explain.js";
import { dispatchWorkflow } from "./ops/dispatch.js";
import { isActualsSlot } from "./econ/actualsSchedule.js";
import { isDigestRetrySlot } from "./econ/digestRetry.js";
import { ensureAllSchemas, schemaCurrent, schemaVersion, registeredSchemas, SCHEMA_KEY } from "./schemaGate.js";

// همان رشته‌هایی که در wrangler.toml هستند. اگر یکی عوض شد و دیگری نه،
// آن کران به شاخه‌ی همگام‌سازی می‌افتد و پیام هرگز نمی‌رود - پس اینجا
// نوشته شده‌اند تا در یک نگاه با هم مقایسه شوند.
const DIGEST_CRON = "0 4 * * *";
const ALERT_CRON = "*/5 * * * *";
// جمع‌آوری داده‌ی تقویم. ساعتی، همان فاصله‌ای که n8n داشت: فید هفتگی است
// و تندتر خواندنش چیزی تازه‌تر نمی‌آورد، فقط شانس ۴۲۹ گرفتن را بالا
// می‌برد. دقیقه‌ی ۱۷ عمدی است تا در ازدحام سرِ ساعت نیفتد.
const INGEST_CRON = "17 * * * *";
// گزارش روزانه‌ی فروش: ۲۱:۰۰ تهران = ۱۷:۳۰ UTC. تهران ساعت تابستانی
// ندارد، پس این نگاشت تمام سال ثابت است.
const SALES_REPORT_CRON = "30 17 * * *";

// مسیر ثابتِ وبهوک. عمداً توکن در آن نیست - توضیحش کنار خودِ مسیر.
const WEBHOOK_PATH = "/webhook/tg";

// grammy طبیعتاً روی اولین استفاده از بات یک درخواست getMe به تلگرام
// می‌زند تا اطلاعات خود بات را بگیرد. چون این Worker برای هر پیام یک
// نمونه‌ی تازه از Bot می‌سازد (روی Cloudflare Workers نمی‌شود حالت
// سراسری بین درخواست‌ها به‌طور مطمئن نگه داشت)، این یعنی یک رفت‌وبرگشت
// اضافه‌ی غیرضروری به تلگرام روی هر تک پیام - که با انباشته شدن روی
// هم (چک عضویت + نوشتن در D1 + چند پیام پشت‌سرهم) می‌تواند به تایم‌اوت
// سمت کلاینت تلگرام برای answerCallbackQuery نزدیک شود. اطلاعات بات
// ثابت است، پس یک‌بار می‌گیریم و به تمام نمونه‌های بعدی تزریق می‌کنیم -
// در حافظه‌ی این isolate تا وقتی گرمه.
let cachedBotInfo = null;

// فهرست دستورها فقط یک‌بار روی هر isolate سرد ثبت می‌شود.
//
// بدون این، کاربر وقتی / را تایپ می‌کند هیچ پیشنهادی نمی‌بیند و دکمه‌ی
// منوی تلگرام خالی است - برای رباتی که قرار است عمومی شود، یعنی نیمی از
// کاربران هرگز /help را پیدا نمی‌کنند. تلگرام این فراخوانی را idempotent
// می‌داند، پس تکرارش روی isolateهای بعدی ضرری ندارد.
let commandsRegistered = false;

// نشانه‌ی دیپلوی. هر بار که باید بدانیم کدام نسخه روی پروداکشن نشسته،
// این رشته عوض می‌شود - «کد را پوش کردم» با «کد بالا آمد» یکی نیست، و
// تنها راهِ تشخیص، رشته‌ای است که خودِ ورکر برمی‌گرداند.
const BUILD = "econ+outbox+miniapp+faq+public+kb-52-sprite+crm-d2-246-book-edit";

// تلگرام پست‌های کانال را فقط وقتی می‌فرستد که allowed_updates وبهوک
// آن‌ها را شامل شود.
//
// اگر وبهوک زمانی با فهرست محدودی ثبت شده باشد - مثلاً فقط message و
// callback_query، که در نصب‌های n8n رایج است - پست‌های کانال سمت تلگرام
// دور ریخته می‌شوند و هرگز به ورکر نمی‌رسند. از بیرون این دقیقاً شبیه
// «ربات کار نمی‌کند» است: نه خطایی، نه لاگی، هیچ.
//
// فهرست خالی یعنی «همه‌ی انواع پیش‌فرض» که channel_post را شامل می‌شود،
// پس فقط فهرست‌های صریحِ ناقص اصلاح می‌شوند.
//
// هر دو نوع لازم‌اند، نه فقط اولی: حذف محتوا با ویرایش کپشن همان پست
// انجام می‌شود و ویرایش، edited_channel_post است. نسخه‌ی قبلی این تابع
// به‌محض دیدن channel_post برمی‌گشت و edited_channel_post هرگز اضافه
// نمی‌شد - ویرایش‌ها بی‌صدا سمت تلگرام دور ریخته می‌شدند.
export const REQUIRED_UPDATES = ARCHIVE_REQUIRED_UPDATES;

async function ensureChannelPostsAllowed(bot,env={}) {
  const info = await bot.api.getWebhookInfo();
  const allowed = info && info.allowed_updates;
  if (!Array.isArray(allowed) || allowed.length === 0) return;
  const missing = REQUIRED_UPDATES.filter((t) => !allowed.includes(t));
  if (missing.length === 0) return;
  if (!info.url) return;

  const next = [...new Set([...allowed, ...REQUIRED_UPDATES])];
  // همان آدرس قبلی دوباره ثبت می‌شود و فقط فهرست گسترده می‌شود.
  // drop_pending_updates عمداً false است تا پیامی در صف از بین نرود.
  await bot.api.setWebhook(info.url, { allowed_updates: next, drop_pending_updates: false, ...(env.WEBHOOK_SECRET?{secret_token:env.WEBHOOK_SECRET}:{}) });
  console.log("allowed_updates اصلاح شد:", JSON.stringify(next));
}


// پردازش یک آپدیت تلگرام. از دو مسیر صدا زده می‌شود، پس یک‌جا نوشته
// شده - وگرنه روزی یکی‌شان اصلاح می‌شد و دیگری نه.
//
// تلگرام آپدیت‌ها را برای هر بات پشت‌سرهم می‌فرستد و اگر پاسخ ۲۰۰ نگیرد،
// همان آپدیت را دوباره و دوباره می‌فرستد. یعنی یک آپدیتِ مسموم که همیشه
// خطا می‌دهد، صف را کامل می‌بندد و هیچ پیام دیگری از هیچ کاربری پردازش
// نمی‌شود - رباتی که کاملاً مرده به نظر می‌رسد، به‌خاطر یک پیام.
//
// پس هر خطای پیش‌بینی‌نشده اینجا گرفته می‌شود و باز ۲۰۰ برمی‌گردد: آن یک
// آپدیت از دست می‌رود، ولی بقیه راه می‌افتند.
//
// مهم: این حفاظ کلِ تابع را می‌گیرد، نه فقط پردازش آپدیت را. نسخه‌ی قبلی
// فقط دور webhookCallback بود و bot.init() بیرونش می‌ماند - یک getMe که
// به تلگرام نمی‌رسید، ورکر را ۵۰۰ می‌کرد و همان صف را می‌بست که این حفاظ
// قرار بود باز نگه دارد.
// ربات یک بار برای هر ایزوله ساخته می‌شود، نه برای هر پیام.
//
// createBot صدها دستگیره و یک transformer ثبت می‌کند. تا ۱۱ نوامبر این
// کار برای هر آپدیت از نو انجام می‌شد - CPUِ تکراری روی هر کلیک، در
// حالی که پلنِ رایگان حدودِ ۱۰ میلی‌ثانیه به هر اجرا می‌دهد. هیچ حالتی
// از یک آپدیت در خودِ bot نمی‌ماند (هر آپدیت ctxِ خودش را دارد)، و env
// در یک ایزوله همان bindingها را دارد. اگر توکن عوض شود، از نو ساخته
// می‌شود.
// Do not abandon the FAQ request when the default grammY timeout expires.
// Keep the original promise alive after acknowledging a slow Telegram update.
export async function finishUpdate(task, execution, delay=7500) {
  if (!execution?.waitUntil) return task;
  let timer;
  const slow = new Promise(resolve => {
    timer = setTimeout(() => {
      execution.waitUntil(task.catch(() => console.error("Background update failed")));
      resolve(new Response("ok"));
    }, delay);
  });
  try { return await Promise.race([task, slow]); }
  finally { clearTimeout(timer); }
}

let cachedHandler = null;
let cachedHandlerToken = "";

async function handleTelegramUpdate(request, env, execution) {
  try {
    if (cachedHandler && cachedHandlerToken === env.BOT_TOKEN) {
      return await cachedHandler(request, execution);
    }
    const bot = createBot(env.BOT_TOKEN, env, cachedBotInfo, BUILD);
    if (!cachedBotInfo) {
      await bot.init();
      cachedBotInfo = bot.botInfo;
    }
    // شکستش نباید جلوی پردازش پیام را بگیرد: یک فهرست دستور، به‌اندازه‌ی
    // پاسخ ندادن به کاربر مهم نیست.
    if (!commandsRegistered) {
      commandsRegistered = true;
      await bot.api
        .setMyCommands(PUBLIC_COMMANDS)
        .catch((err) => console.error("ثبت فهرست دستورها شکست خورد:", err && err.message));
      await ensureChannelPostsAllowed(bot,env).catch((err) =>
        console.error("بررسی allowed_updates شکست خورد:", err && err.message)
      );
    }
    const receive = webhookCallback(bot, telegramAdapter, {timeoutMilliseconds:Infinity});
    const handler = (req, execution) => finishUpdate(receive(req,execution), execution);
    cachedHandler = handler;
    cachedHandlerToken = env.BOT_TOKEN;
    return await handler(request, execution);
  } catch (err) {
    console.error("پردازش آپدیت شکست خورد:", err && (err.stack || err.message));
    return new Response("ok", { status: 200 });
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // بدون این، پاسخ می‌تواند کش شود و ساعت‌ها همان خطای قدیمی را نشان
      // بدهد در حالی که مشکل حل شده - دقیقاً چیزی که تشخیص را گمراه می‌کند.
      "Cache-Control": "no-store, max-age=0",
      // صفحه‌ی CRM روی دامنه‌ی دیگری است. بدون این هدر روی پاسخِ ۴۰۱ هم،
      // مرورگر متن خطا را دور می‌ریزد و صفحه فقط «خطای شبکه» می‌بیند -
      // یعنی «کلید غلط است» و «ورکر خوابیده» از هم جدا نمی‌شوند.
      "Access-Control-Allow-Origin": "*",
    },
  });
}

async function handleAdmin(request, url, env) {
  // صفحه‌ی هوش مصنوعی CRM رمز جدا نمی‌خواهد.
  //
  // مدیر یک‌بار وارد CRM شده و توکن دارد؛ همان توکن را می‌فرستد و ورکر
  // از n8n می‌پرسد معتبر است یا نه. کلید مدیر همچنان کار می‌کند و
  // پایین‌تر بررسی می‌شود - هم برای مسیرهای تشخیصی، هم به‌عنوان راه
  // ورود وقتی n8n خوابیده و توکن قابل بررسی نیست.
  if (url.pathname.startsWith("/admin/ai/")) {
    const auth = request.headers.get("authorization") || "";
    const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : "";
    if (token && (await isValidCrmSession(env, token))) {
      return handleAiApi(request, url, env);
    }
  }

  // ADMIN_KEY کلید مخصوص همین مسیرهای تشخیصی است و اگر نبود، به کلید
  // تقویم برمی‌گردد.
  //
  // چرا جدا: ECON_EXPORT_KEY یک راز مشترک با n8n است. برای عوض کردنش
  // باید هر دو طرف هم‌زمان به‌روز شوند، وگرنه همگام‌سازی تقویم می‌شکند -
  // یعنی برای «می‌خواهم یک مسیر تشخیصی را باز کنم» باید یک سیستم زنده را
  // دست‌کاری کرد. ADMIN_KEY هیچ طرف دیگری ندارد، پس هر وقت لازم شد
  // بی‌خطر عوض می‌شود.
  const expected = env.ADMIN_KEY || env.ECON_EXPORT_KEY;

  if (!expected) {
    // نامِ متغیرها را برمی‌گرداند، نه مقدارشان. دلیلش این است که «اسم را
    // غلط نوشته‌ای»، «فاصله‌ی اضافه چسبیده» و «اصلاً اضافه نشده» از بیرون
    // یک شکل دارند و بدون دیدن فهرست واقعی نمی‌شود از هم جدایشان کرد.
    // JSON.stringify روی نام‌ها اجرا می‌شود تا فاصله یا کاراکتر نامرئی
    // داخل اسم هم دیده شود.
    const names = Object.keys(env).sort();
    return json(
      {
        ok: false,
        build: BUILD,
        error: "هیچ‌کدام از ADMIN_KEY و ECON_EXPORT_KEY تنظیم نشده‌اند",
        hint: "این‌ها متغیرهایی هستند که ورکر واقعاً می‌بیند - اگر نامی در فهرست نیست یعنی در بخش Runtime ذخیره نشده",
        bindings_present: names.map((n) => JSON.stringify(n)),
        count: names.length,
      },
      503
    );
  }
  // کلید هم از هدر پذیرفته می‌شود هم از کوئری. دلیلش این نیست که راحت‌تر
  // است: اگر کلید کاراکتر + داشته باشد، در رشته‌ی کوئری به فاصله تبدیل
  // می‌شود و بدون اینکه کسی بفهمد چرا، ۴۰۱ می‌گیرد. هدر این تله را ندارد.
  const provided = request.headers.get("x-admin-key") || url.searchParams.get("key") || "";

  if (provided !== expected) {
    // «کلید غلط»، «فاصله‌ی اضافه‌ی کپی‌شده» و «+ که در URL خراب شد» از
    // بیرون یک شکل دارند. این سه نشانه آن‌ها را از هم جدا می‌کنند بدون
    // اینکه خود کلید یا مقدارش جایی برود.
    return json(
      {
        ok: false,
        error: "unauthorized",
        hint: "کلید ارسالی با کلید ورکر یکی نیست",
        diagnostics: {
          provided_length: provided.length,
          length_matches: provided.length === String(expected).length,
          matches_if_trimmed: provided.trim() === String(expected).trim(),
          // اگر این true باشد یعنی + در URL به فاصله تبدیل شده؛ همان کلید
          // را در هدر x-admin-key بفرستید یا + را %2B بنویسید.
          matches_if_plus_restored:
            provided.replace(/ /g, "+") === String(expected),
          sent_via: request.headers.get("x-admin-key") ? "header" : "query",
          // کدام کلید ملاک است - تا معلوم باشد کجا باید ست شود.
          checking_against: env.ADMIN_KEY ? "ADMIN_KEY" : "ECON_EXPORT_KEY",
        },
      },
      401
    );
  }

  if(url.pathname==='/admin/business-student-status')return json({build:BUILD,...await businessStudentStatus(env)});
  if(url.pathname==='/admin/business-student-enable'){
    if(request.method!=='POST')return json({ok:false,error:'POST required'},405);
    return json({build:BUILD,...await businessStudentStatus(env,{apply:true})});
  }

  if(url.pathname==='/admin/student-archive-status')return json({build:BUILD,...await archiveInventory(env)});
  if(url.pathname==='/admin/student-archive-upgrade'||url.pathname==='/admin/student-archive-selftest'){
    if(request.method!=='POST')return json({ok:false,error:'POST required'},405);
    return json({build:BUILD,...await (url.pathname==='/admin/student-archive-upgrade'?upgradeRegisteredArchives(env,url.searchParams.get('after')||''):selfTestArchive(env))});
  }
  if(url.pathname==='/admin/student-group-selftest'){
    if(request.method!=='POST')return json({ok:false,error:'POST required'},405);
    return json({build:BUILD,...await selfTestGroupImport(env)});
  }
  if(url.pathname==='/admin/student-import-status')return json({ok:true,build:BUILD,...importStatus(env)});
  if(url.pathname==='/admin/student-import-selftest'){
    if(request.method!=='POST')return json({ok:false,error:'POST required'},405);
    return json({build:BUILD,...await selfTestImport(env)});
  }

  if (url.pathname === "/admin/telegram-broadcast-fast-enable") {
    if(request.method!=="POST")return json({ok:false,error:"POST required"},405);
    const result=await enableParallelBroadcast(env);
    if(result.enabled)result.dispatch=await dispatchWorkflow(env,"telegram-broadcast-fast.yml");
    return json({build:BUILD,...result});
  }
  if (url.pathname === "/admin/telegram-broadcast") {
    if(url.searchParams.get("diagnose")==="1") return json({ok:true,build:BUILD,diagnosis:await diagnoseBroadcast(env)});
    await ensureBroadcastSchema(env);
    const row = await env.DB.prepare("SELECT status,COUNT(*) AS count FROM telegram_broadcasts GROUP BY status").all();
    const drafts=await env.DB.prepare("SELECT CASE WHEN kind='bundle' THEN json_array_length(payload,'$.messages') ELSE 1 END AS messages,COUNT(*) AS count FROM telegram_broadcasts WHERE status='draft' GROUP BY messages").all();
    const progress=await env.DB.prepare("SELECT total,sent,skipped,blocked,failed,uncertain,messages_sent,fast_mode,started_at,estimate_base,cooldown_until FROM telegram_broadcasts WHERE status IN ('running','paused')").all();
    return json({ok:true,build:BUILD,sampled_at:Date.now(),progress:progress.results||[],status:row.results||[],draft_message_counts:drafts.results||[],pending:await broadcastPending(env),supported_modes:["text","forward","bundle"],max_messages:3,bundle_order:"per-recipient",pacing_ms:BROADCAST_INTERVAL_MS,dispatch_configured:!!env.GITHUB_DISPATCH_TOKEN});
  }
  if (url.pathname === "/admin/telegram-broadcast-drain") {
    if(request.method!=="POST") return json({ok:false,error:"POST required"},405);
    if(!url.searchParams.has("shards")&&url.searchParams.get("paused-probe")!=="1")return json({ok:true,idle:true,delegated:true});
    return json(await drainBroadcast(env,url.searchParams.get("paused-probe")==="1"?{probePaused:true,limit:1,requestLimit:1}:{shards:url.searchParams.get("shards"),shard:url.searchParams.get("shard"),concurrency:url.searchParams.get("parallel")}));
  }

  if (url.pathname.startsWith("/admin/ai/")) {
    return handleAiApi(request, url, env);
  }

  if (url.pathname === "/admin/sync") {
    try {
      const result = await syncFromN8n(env);
      return json({ ok: true, build: BUILD, synced: result });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  // انتقال CRM از n8n به D1 - مرحله‌ی داده.
  //
  // بدون پارامتر: همه‌ی جدول‌ها، به ترتیبِ نقشه. با ?table=leads فقط
  // یکی، برای وقتی یک جدول شکسته و نباید بقیه دوباره کشیده شوند.
  //
  // idempotent است، پس تا لحظه‌ی سوییچ هر بار می‌شود دوباره اجرایش کرد
  // تا داده‌ی تازه بیاید - و همین است که یک انتقال را از یک قمار جدا
  // می‌کند.
  if (url.pathname === "/admin/crm-import") {
    const one = url.searchParams.get("table");
    try {
      const result = one
        ? [await importTable(env, one)]
        : await importAll(env);
      const failed = result.filter((r) => r.error);
      return json({ ok: failed.length === 0, build: BUILD, tables: result }, failed.length ? 502 : 200);
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  // ثبت وبهوک روی مسیر ثابت.
  //
  // چرا اندپوینت و نه یک آدرس در مرورگر: راه دستی یعنی توکن ربات را در
  // نوار آدرس تایپ کنی، که همان‌جا در تاریخچه‌ی مرورگر می‌ماند و در هر
  // اسکرین‌شاتی پیداست. اینجا توکن از Secret خوانده می‌شود و هیچ‌جا
  // نوشته نمی‌شود.
  //
  // بدون پارامتر فقط وضعیت فعلی را نشان می‌دهد؛ ?apply=yes ثبتش می‌کند.
  if (url.pathname === "/admin/webhook") {
    if (!env.BOT_TOKEN) return json({ ok: false, error: "BOT_TOKEN تنظیم نشده" }, 503);
    const api = "https://api.telegram.org/bot" + env.BOT_TOKEN + "/";
    try {
      const info = await (await fetch(api + "getWebhookInfo")).json();
      const current = (info && info.result) || {};
      const target = url.origin + WEBHOOK_PATH;

      // آدرسِ فعلی می‌تواند خودِ توکن را داخلش داشته باشد - مسیر قدیمی
      // دقیقاً همین شکل بود. برگرداندنِ خام آن یعنی توکن در هر لاگ و
      // هر اسکرین‌شاتی که از این پاسخ گرفته شود پیدا باشد؛ همان چیزی
      // که این اندپوینت قرار بود از آن جلوگیری کند. یک بار همین اتفاق
      // افتاد و توکن باید عوض می‌شد.
      const safeUrl = (u) =>
        String(u || "").replace(/\/webhook\/\d+:[\w-]+/, "/webhook/<توکن پنهان شد>");

      if (url.searchParams.get("apply") !== "yes") {
        return json({
          ok: true,
          build: BUILD,
          secret_set: !!env.WEBHOOK_SECRET,
          current_url: safeUrl(current.url) || "(ثبت نشده)",
          on_new_path: current.url === target,
          pending_updates: current.pending_update_count,
          last_error: current.last_error_message || null,
          target,
          hint: "برای ثبت: همین آدرس را با ?apply=yes صدا بزنید",
        });
      }

      if (!env.WEBHOOK_SECRET) {
        return json({ ok: false, error: "اول WEBHOOK_SECRET را در Secrets بگذارید" }, 400);
      }

      // allowed_updates فعلی حفظ می‌شود و دو نوع لازم به آن اضافه -
      // بازنویسی‌اش با فهرست خالی یعنی پست‌های کانال دوباره قطع شوند.
      const allowed = Array.isArray(current.allowed_updates) && current.allowed_updates.length
        ? [...new Set([...current.allowed_updates, ...REQUIRED_UPDATES])]
        : undefined;

      const res = await fetch(api + "setWebhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: target,
          secret_token: env.WEBHOOK_SECRET,
          // درخواست‌های در صف نباید دور ریخته شوند: هرکدام یک پیام
          // واقعی از یک کاربر واقعی است.
          drop_pending_updates: false,
          ...(allowed ? { allowed_updates: allowed } : {}),
        }),
      });
      const out = await res.json();
      return json({ ok: out.ok === true, build: BUILD, target, telegram: out }, out.ok ? 200 : 502);
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  // پیش‌نمایش گزارش روزانه‌ی فروش.
  //
  // بدون این، تنها راهِ دانستنِ اینکه جای‌گزینِ WF-18 درست کار می‌کند،
  // صبر کردن تا ساعت ۹ شب است - و اگر خراب بود، تازه فردا معلوم می‌شد.
  // پیش‌فرض فقط متن را برمی‌گرداند؛ ?send=yes واقعاً می‌فرستد.
  if (url.pathname === "/admin/sales-report") {
    try {
      const send = url.searchParams.get("send");
      if (send === "yes" || send === "owner") {
        return json({ ok: true, build: BUILD, sent: await sendDailyReport(env, send === "owner" ? "owner" : "admins") });
      }
      const [leads, calls, orders] = await Promise.all([
        env.DB.prepare("SELECT lead_id, created_at FROM crm_leads").all(),
        env.DB.prepare("SELECT call_id, created_at FROM crm_calls").all(),
        env.DB.prepare("SELECT order_id, amount, payment_status, payment_date FROM crm_orders").all(),
      ]);
      const report = buildReport(leads.results || [], calls.results || [], orders.results || []);
      return json({ ok: true, build: BUILD, preview: report.text });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  // خودآزمای CRM: ورود، نشست، خواندن - روی همان D1 پروداکشن.
  if (url.pathname === "/admin/crm-selftest") {
    try {
      const result = await crmSelfTest(env);
      return json({ ok: result.ok, build: BUILD, ...result }, result.ok ? 200 : 502);
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  // نگهداری: دیدن آخرین لیدها و حذفِ ردیف‌های آزمایشی.
  //
  // حذف پیش‌فرضِ خشک دارد: بدون confirm=yes فقط می‌گوید چه چیزی حذف
  // می‌شد. یک شناسه‌ی اشتباه در این مسیر یعنی یک مشتری واقعیِ رفته، و
  // بین «دیدن» و «انجام دادن» باید یک قدمِ صریح باشد.
  if (url.pathname === "/admin/crm-leads") {
    return json({ ok: true, build: BUILD, leads: await recentLeads(env, url.searchParams.get("limit")) });
  }
  if (url.pathname === "/admin/crm-lead-delete") {
    const ids = (url.searchParams.get("ids") || "").split(",");
    const res = await deleteLeads(env, ids, url.searchParams.get("confirm") !== "yes");
    return json({ build: BUILD, ...res }, res.ok ? 200 : 400);
  }

  // پر کردنِ ستون‌های تازه‌ی سطح و موضوع از روی متنِ یادداشت‌ها.
  // بدون confirm=yes فقط می‌شمارد. یک بار لازم است، ولی اجرای دوباره
  // بی‌ضرر است چون فقط ردیف‌های خالی را دست می‌زند.
  if (url.pathname === "/admin/crm-backfill") {
    await ensureCrmSchema(env);
    const res = await backfillBotAnswers(env, url.searchParams.get("confirm") !== "yes");
    return json({ build: BUILD, ...res }, res.ok ? 200 : 400);
  }

  // کلید ارسال تقویم از ورکر - همان کاری که /econsender در تلگرام
  // می‌کند، از بیرون.
  //
  // چرا دو راه: لحظه‌ی انتقال باید یک ترتیب دقیق داشته باشد (اول خاموش
  // کردن ارسال n8n، بعد روشن کردن این)، و آن ترتیب را کسی اجرا می‌کند که
  // همان لحظه به n8n هم دسترسی دارد. مجبور کردنش به رفتن به تلگرام وسط
  // کار، یعنی چند دقیقه فاصله بین دو قدم - که دقیقاً همان چند دقیقه‌ای
  // است که یا هیچ پیامی نمی‌رود یا هر پیام دو بار می‌رود.
  // کلیدِ سلامِ دوشنبه، و «امروز را استثنائاً بفرست».
  //
  // خواندنِ بی‌پارامتر چیزی را عوض نمی‌کند و فقط وضعیت و متنِ این هفته
  // را نشان می‌دهد - تا بشود پیش از روشن کردن، دید چه چیزی قرار است
  // برود.
  if (url.pathname === "/admin/econ-greet") {
    const state = (url.searchParams.get("state") || "").toLowerCase();
    if (state === "on" || state === "off") await writeConfig(env, GREET_FLAG, state);
    // today=1 یعنی همین امروز، حتی اگر دوشنبه نباشد. تاریخِ تهران نوشته
    // می‌شود نه یک پرچمِ خالی، پس فردا خودبه‌خود بی‌اثر می‌شود.
    const today = url.searchParams.get("today");
    if (today === "1") await writeConfig(env, GREET_FORCE, digestRef());
    if (today === "0") await writeConfig(env, GREET_FORCE, "");
    const ref = digestRef();
    // پیشرفتِ ارسالِ امروز. بدونِ این، تنها راهِ فهمیدنِ «به چند نفر
    // رسیده» شمردنِ دستی در D1 بود - و سلام دقیقاً همان چیزی است که
    // وسطِ ارسال می‌خواهی بدانی کجای کار است.
    let progress = null;
    try {
      progress = await greetAudienceStats(env, "greet", ref);
      // بلاک‌کرده‌ها هم کم می‌شوند. بدونِ آن، «در صف» عملاً همان تعدادِ
      // بلاک‌کرده را نشان می‌داد - کسانی که هرگز پیامی نمی‌گیرند - و
      // ارسالِ تمام‌شده ناتمام به‌نظر می‌رسید.
      progress.pending = Math.max(
        0,
        progress.total - progress.blocked - progress.opted_out - progress.sent_today
      );
    } catch {
      progress = null;
    }
    return json({
      ok: true,
      build: BUILD,
      greet: {
        enabled: String(await readConfig(env, GREET_FLAG).catch(() => "")).toLowerCase() === "on",
        force_date: String(await readConfig(env, GREET_FORCE).catch(() => "")),
        today: ref,
        text_this_week: greetTextFor(ref),
        progress,
      },
    });
  }

  if (url.pathname === "/admin/econ-sender") {
    const state = (url.searchParams.get("state") || "").toLowerCase();
    if (state === "on" || state === "off") {
      await writeConfig(env, SENDER_FLAG, state);
    }
    return json({ ok: true, build: BUILD, econ_sender: await senderStatus(env) });
  }

  /**
   * یک تکه از خلاصه‌ی روزانه، به‌درخواستِ بیرون.
   *
   * چرا لازم است: هر پیامِ تلگرام یک subrequest است و پلنِ رایگانِ
   * کلادفلر حدود ۵۰ تا به هر اجرا می‌دهد. با دو هزار مشترک، هیچ اجرای
   * واحدی نمی‌تواند خلاصه را تمام کند - و کرانِ پنج‌دقیقه‌ای هم چهار
   * ساعت طول می‌کشد.
   *
   * ولی سقف روی هر اجراست، نه روی روز. پس هر درخواستِ تازه یک بودجه‌ی
   * تازه می‌گیرد، و اگر کسی از بیرون پشتِ سرِ هم صدا بزند، خلاصه در چند
   * دقیقه تمام می‌شود. آن «کسی» گیت‌هاب اکشنز است - همان جایی که همین
   * حالا داده‌ی تقویم را به ورکر می‌فرستد.
   *
   * GET است چون ops-probe و همین ورک‌فلوها GET می‌زنند، و مثل
   * /admin/sales-report پشتِ کلیدِ مدیر است. تکرارش بی‌ضرر است: دفترِ
   * ارسال جلوی پیامِ دوباره را می‌گیرد.
   *
   * force=1 پرچمِ «امروز تمام شد» را نادیده می‌گیرد. لازم می‌شود وقتی
   * مخاطب بعد از زده شدنِ پرچم بزرگ‌تر شده - مثل روزی که خلاصه از
   * «مشترکین» به «همه‌ی اعضا» تغییر کرد. بی‌خطر است: فرستنده هنوز از
   * روی دفترِ ارسال کار می‌کند، پس کسی پیامِ دوم نمی‌گیرد.
   */
  if (url.pathname === "/admin/econ-digest") {
    const date=url.searchParams.get('date')||businessDate();
    const gate=digestWindow(new Date(),date);
    if(!gate.allowed)return json({ok:true,build:BUILD,skipped:gate.reason,expired:gate.reason.startsWith('expired'),business_date:date,done:false});
    const of=Number(url.searchParams.get('shards'))||0,index=Number(url.searchParams.get('shard'))||0;
    const shard=of>1?{of,index}:null;
    return json({ok:true,build:BUILD,...await runDailyDigest(env,new Date(),shard,{date})});
  }
  if(url.pathname==='/admin/econ-morning') {
    const date=url.searchParams.get('date')||businessDate();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T04:00:00Z'))||new Date(date+'T04:00:00Z').toISOString().slice(0,10)!==date)return json({ok:false,error:'Invalid date'},400);
    const prepared=await readPreparedDigest(env,date);
    const preview=url.searchParams.get('preview')==='1'?await buildDigest(env,new Date(date+'T04:00:00Z')):undefined;
    return json({ok:true,build:BUILD,date,window:digestWindow(new Date(),date),state:await readMorningStatus(env,date),prepared:prepared?{date:prepared.date,hash:prepared.hash,prepared_at:prepared.prepared_at}:null,preview});
  }
  if(url.pathname==='/admin/econ-maintenance') {
    if(request.method!=='POST')return json({ok:false,error:'POST required'},405);
    return json({ok:true,build:BUILD,result:await maintainMorning(env)});
  }

  /**
   * درِینِ هشدار - همان چیزی که خلاصه از اول داشت و هشدار نداشت.
   *
   * ─── چرا لازم شد ──────────────────────────────────────────────
   *
   * اندازه‌گیریِ ۸ اکتبر: ۳٬۳۸۴ مشترکِ فعال، و هر خبرِ مهم به ۵۴۰ نفر
   * رسیده بود - دقیقاً ۱۲ تیکِ پنج‌دقیقه‌ای × ۴۵ پیام، یعنی سقفِ بودجه
   * و نه چیزِ دیگر. ۸۴٪ مشترکین هیچ‌وقت هشدار نگرفتند، و ۴۱۵ نفری که
   * «۵ دقیقه قبل» را انتخاب کرده بودند عملاً هرگز - چون پنجره‌شان یک
   * تیک است و تا نوبتشان برسد بودجه را پنجره‌های بلندتر برده‌اند.
   *
   * ─── نشانگر در پاسخ، نه در دیتابیس ───────────────────────────
   *
   * برخلافِ خلاصه، نشانگر اینجا ذخیره نمی‌شود: هشدار `ref`ِ یکتای
   * روزانه ندارد، پس کلیدِ «نشانگرِ امروز» معنایی ندارد و پاک کردنش
   * هم جایی ندارد. ورک‌فلو `cursor` را از پاسخ می‌گیرد و به دورِ بعد
   * می‌دهد - هر درِین یک پیمایشِ کاملِ تازه و بی‌حالت.
   */
  if (url.pathname === "/admin/econ-alert-drain") {
    const of = Number(url.searchParams.get("shards")) || 0;
    const index = Number(url.searchParams.get("shard")) || 0;
    const shard = of > 1 ? { of, index } : null;
    // رشته‌ی خالی یعنی «از اول». خودِ پاسخ همین را برمی‌گرداند، پس
    // ورک‌فلو لازم نیست دورِ اول را جور دیگری صدا بزند.
    const after = url.searchParams.get("after") || null;
    // بی‌شارد و بی‌نشانگر، runAlertSweep رفتارِ قدیمیِ «از اولِ فهرست»
    // را دارد. برای درِین همیشه صفحه‌بندی می‌خواهیم، پس اگر شاردی هم
    // داده نشده، نشانگرِ خالی را صریح می‌فرستیم.
    // dry=1 فقط می‌شمارد و نشانگر را جلو می‌برد - هیچ claimی، هیچ
    // ارسالی، هیچ نوشتنی. برای این است که بشود صفحه‌بندی را روی جدولِ
    // واقعی امتحان کرد بی‌آنکه منتظرِ یک خبرِ واقعی ماند.
    const dry = url.searchParams.get("dry") === "1";
    const r = await runAlertSweep(env, new Date(), shard, after || (shard ? null : ""), dry);
    return json({ ok: true, build: BUILD, ...r });
  }

  /**
   * گزارشِ استفاده: کدام بخشِ ربات بیشتر به کار می‌رود.
   *
   * فقط می‌خواند و فقط جمع می‌زند - هیچ شناسه‌ی کاربری، نام یا شماره‌ای
   * برنمی‌گردد. برای همین است که می‌شود از یک ورک‌فلوی عمومی صدایش زد.
   *
   * منبعِ اصلی content_requests است: هر بار که کاربر فایلی، ویسی یا
   * جلسه‌ای را می‌گیرد یک ردیف اینجا می‌نشیند. این دقیق‌ترین چیزی است که
   * داریم، ولی همه‌ی ربات نیست - زدنِ دکمه‌ی منو جایی ثبت نمی‌شود، پس
   * بخش‌هایی که فقط متن نشان می‌دهند در این شمارش دیده نمی‌شوند.
   * بقیه‌ی جدول‌ها (تقویم، هوش مصنوعی، لید، تیکت) هر کدام رد پای بخشِ
   * خودشان‌اند و کنارِ هم تصویر را کامل می‌کنند.
   *
   * ?days=N پنجره را عوض می‌کند؛ پیش‌فرض ۳۰ روز.
   */
  // فهرستِ فایل‌های بارگذاری‌شده.
  //
  // چرا لازم شد: آکادمی فایلی را در کانال پست می‌کند و می‌پرسد «رفت؟».
  // تا پیش از این تنها راهِ جواب، زدنِ خودِ دکمه در ربات بود - که یعنی
  // برای یک بررسیِ ساده باید یک تحویلِ واقعی انجام می‌شد و در
  // content_requests هم ثبت می‌شد، یعنی آمارِ استفاده را کثیف می‌کرد.
  //
  // file_id برگردانده نمی‌شود. راز نیست، ولی چیزی هم به این سؤال اضافه
  // نمی‌کند و این پاسخ از راهِ لاگِ یک ورک‌فلوی عمومی خوانده می‌شود.
  // آنچه لازم است همین سه‌تاست: هست یا نه، از چه نوع، و کِی عوض شد.
  if (url.pathname === "/admin/spot-archive") {
    if (!env.ADMIN_KEY || request.headers.get("x-admin-key") !== env.ADMIN_KEY)
      return json({ ok: false }, 401);
    const pilot = request.method === "POST" && url.searchParams.get("confirm") === "spot-test-120-188-189";
    const upload = request.method === "POST" && url.searchParams.get("confirm") === "spot-copy-120-188-189";
    const bulk = request.method === "POST" && url.searchParams.get("confirm") === "spot-library-294";
    if (request.method !== "GET" && !pilot && !upload && !bulk) return json({ ok: false }, 405);
    try {
      return json({build:BUILD,...await spotStatus(env,bulk ? "library" : upload ? "copy" : pilot)});
    } catch {
      return json({ok:false,reason:"archive_check_unavailable"},503);
    }
  }

  if (url.pathname === "/admin/voice-status") {
    if (request.method !== "GET") return json({ ok: false }, 405);
    if (!env.ADMIN_KEY || request.headers.get("x-admin-key") !== env.ADMIN_KEY)
      return json({ ok: false }, 401);
    // Fixed owner set only. No chat identifiers or per-account data in ops logs.
    const chats = await Promise.all(OWNER_IDS.map(id => inspectChat(env, id)));
    const checked = chats.filter(chat => chat.ok && chat.type === "private");
    return json({
      checked: checked.length,
      restricted: checked.filter(chat => chat.restricted_voice_video).length,
      unavailable: chats.length - checked.length,
    });
  }

  if (url.pathname === "/admin/expert-video-status") {
    return json({ ok: true, build: BUILD, ...await expertVideoStatus(env) });
  }

  if (url.pathname === "/admin/content") {
    const prefix = (url.searchParams.get("prefix") || "").slice(0, 60);
    try {
      const rows = await env.DB.prepare(
        `SELECT content_id, file_type, active, COALESCE(hidden, 0) AS hidden,
                updated_at, LENGTH(COALESCE(file_id, '')) AS id_len
           FROM content_library
          WHERE content_id LIKE ? ESCAPE '\\'
          ORDER BY content_id`
      )
        .bind(prefix.replace(/[\\%_]/g, "\\$&") + "%")
        .all();
      const items = (rows.results || []).map((r) => ({
        id: r.content_id,
        // id_len صفر یعنی ردیف هست ولی فایلی پشتش نیست - حالتی که با
        // «اصلاً ردیفی نیست» فرق دارد و از بیرون یک شکل دیده می‌شد.
        has_file: Number(r.id_len) > 0,
        type: r.file_type || null,
        active: Number(r.active) === 1,
        hidden: Number(r.hidden) === 1,
        updated_at: r.updated_at || null,
      }));
      return json({
        ok: true,
        build: BUILD,
        prefix: prefix || "(همه)",
        count: items.length,
        ready: items.filter((x) => x.has_file && x.active && !x.hidden).length,
        items,
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 500);
    }
  }

  // یک روز از تقویم، همان‌طور که در جدول نشسته - کنارِ همان روز در
  // خودِ فید.
  //
  // سوالی که این جواب می‌دهد: «خبری که در فارکس‌فکتوری دیدم چرا در ربات
  // نیست؟» سه جواب ممکن دارد و از بیرون هر سه یک شکل‌اند - اصلاً دریافت
  // نشده، دریافت شده ولی سطحش فرق دارد، یا هست و نمای کاربر آن را
  // فیلتر کرده. فقط می‌خواند.
  if (url.pathname === "/admin/econ-day") {
    const date = (url.searchParams.get("date") || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    try {
      const rows = await env.DB.prepare(
        `SELECT date, time, event, currency, importance, status, actual, last_updated
           FROM econ_events WHERE date = ? ORDER BY time`
      ).bind(date).all();
      const stored = (rows.results || []).map((r) => ({
        time: r.time || "",
        cur: r.currency || "",
        imp: r.importance || "",
        title: r.event || "",
        status: r.status || "",
        seen: r.last_updated || "",
      }));

      // همان روز در فید. اگر ردیفی اینجا باشد و در جدول نه، مشکل در
      // دریافت است نه در نمایش.
      let feed = null;
      try {
        const res = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {
          signal: AbortSignal.timeout(15000),
          headers: { "User-Agent": "sobhansamadi-bot/1.0 (+https://sobhansamadi.com)" },
        });
        if (res.ok) {
          const all = await res.json();
          feed = (Array.isArray(all) ? all : [])
            .filter((e) => e && String(e.date || "").slice(0, 10) === date)
            .map((e) => ({
              time: String(e.date || "").slice(11, 16),
              cur: e.country || "",
              imp: String(e.impact || "").toLowerCase(),
              title: e.title || "",
            }));
        } else feed = { error: "فید " + res.status };
      } catch (err) {
        feed = { error: String(err && err.message) };
      }

      const byImp = (list) => {
        const c = {};
        for (const x of list || []) c[x.imp || "?"] = (c[x.imp || "?"] || 0) + 1;
        return c;
      };

      // شمارشِ خلاصه‌ی صبح، جدا.
      //
      // بدونِ این، «امروز سه خبرِ مهم داریم» و «خلاصه نوشت هیچ خبری
      // نیست» هر دو می‌توانند درست باشند و از بیرون متناقض به نظر
      // برسند - چون خلاصه عمداً فقط دلار است و کم‌اهمیت را هم کنار
      // می‌گذارد. همان فیلترِ buildDigest، عیناً.
      const digestRows = stored.filter(
        (x) => (x.cur === "USD" || x.cur === "All") && x.imp !== "low"
      );

      // تازه‌ترین ردیف. اگر این عدد ساعت‌ها عقب باشد، یعنی جمع‌آوری
      // نرسیده - و خلاصه‌ی صبح روی داده‌ی کهنه ساخته شده.
      const freshest = stored.reduce((a, x) => (x.seen > a ? x.seen : a), "");
      const hit = (list) =>
        q ? (Array.isArray(list) ? list : []).filter((x) => String(x.title).toLowerCase().includes(q)) : undefined;

      return json({
        ok: true,
        build: BUILD,
        date,
        stored_count: stored.length,
        stored_by_importance: byImp(stored),
        // آنچه خلاصه‌ی صبح واقعاً می‌بیند: دلار و جهانی، بدونِ کم‌اهمیت.
        digest_count: digestRows.length,
        digest_rows: digestRows.map((x) => x.time + " " + x.cur + " " + x.imp + " — " + x.title),
        freshest_row: freshest || null,
        feed_count: Array.isArray(feed) ? feed.length : null,
        feed_by_importance: Array.isArray(feed) ? byImp(feed) : null,
        // ?q=trump تا لاگِ ورک‌فلو زیرِ صد ردیف دفن نشود.
        q: q || null,
        stored_match: hit(stored),
        feed_match: Array.isArray(feed) ? hit(feed) : feed,
        stored: q ? undefined : stored,
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 500);
    }
  }

  // چند نفر همین حالا و در بازه‌های اخیر با ربات کار کرده‌اند.
  //
  // «فعال» یعنی پیام یا دکمه‌ای زده (touchUser روی هر به‌روزرسانی
  // last_interaction_at را می‌نویسد) و ربات را بلاک نکرده. همان تعریفِ
  // /members، با بازه‌های کوتاه‌تر برای «همین حالا». فقط می‌خواند؛ هر
  // فراخوانی حدودِ ۱۵ شمارش روی user_state است، پس پشتِ سرِ هم صدایش
  // نزنید.
  // پیشرفتِ یک ارسالِ دسته‌ای: /admin/batch?kind=notice&ref=2026-11-09-voice
  if (url.pathname === "/admin/batch") {
    const kind = (url.searchParams.get("kind") || "digest").replace(/[^a-z]/g, "");
    const ref = (url.searchParams.get("ref") || digestRef()).replace(/[^0-9a-z-]/gi, "");
    return json({ ok: true, build: BUILD, batch: await batchProgress(env, kind, ref) });
  }

  // نسخه‌ی طرحِ جدول‌ها (schemaGate.js). ?build=1 همه را از نو می‌سازد و
  // نسخه را می‌نویسد - همان کاری که کرانِ ده‌دقیقه‌ای خودش می‌کند.
  if (url.pathname === "/admin/schema") {
    const build = url.searchParams.get("build") === "1";
    const result = build ? await ensureAllSchemas(env, { force: true }) : null;
    return json({
      ok: true,
      build: BUILD,
      version: schemaVersion(),
      stored: await readConfig(env, SCHEMA_KEY).catch(() => null),
      current: await schemaCurrent(env),
      schemas: registeredSchemas(),
      result,
    });
  }

  if (url.pathname === '/admin/support-followup') {
    if (request.method==='GET' && url.searchParams.get('action')==='quality-status') {
      const current=await followupStatus(env);
      const end=Date.now();
      // Validate the live aggregate without exporting private statistics to ops logs.
      const counts=await qualityCounts(env,{start:end-86400000,end});
      return json({build:BUILD,enabled:current.enabled,mode:current.mode,reminders:current.reminders,
        recipients_count:current.recipients_count,report:qualitySchedule,
        manager_report:current.enabled?await managerReportStatus(env,end):null,
        totals_consistent:counts.direct+counts.uncertain+counts.context+counts.human+counts.outside===counts.total});
    }
    if (request.method === 'GET' && url.searchParams.get('action')==='resolve')
      return json({ok:true,build:BUILD,requested:await resolveFollowupManagers(env)});
    if (request.method === 'GET') return json({build:BUILD,...await followupStatus(env)});
    if (request.method !== 'POST') return json({ok:false,error:'Method not allowed'},405);
    const action=url.searchParams.get('action');
    if (action==='report-names') {
      if (!env.ADMIN_KEY || request.headers.get('x-admin-key')!==env.ADMIN_KEY)
        return json({ok:false,error:'Forbidden'},403);
      let names;
      try{names=await unpackNotice(env,url.searchParams.get('id'),url.searchParams.get('chunk'));}
      catch{return json({ok:false,error:'Invalid private payload'},400);}
      const result=await setManagerReportNames(env,names);
      return json({build:BUILD,...result},result.ok?200:400);
    }
    if (action==='quality-preview') return json({build:BUILD,...await previewQuality(env,url.searchParams)});
    if (action==='enable') return json({build:BUILD,...await activateFollowup(env)});
    if (action==='sweep') return json({build:BUILD,...await sweepFollowup(env)});
    if (action==='register-managers') return json({build:BUILD,...await registerFollowupManagers(env)});
    if (action==='refresh-cards') return json({build:BUILD,...await refreshPrivateSupportCards(env)});
    if (action==='preview-reply-test') return json({build:BUILD,...await preparePrivateReplyTest(env)});
    if (action==='label-previous-answer') {
      const ref=await unpackNotice(env,url.searchParams.get('id'),url.searchParams.get('chunk'));
      return json({build:BUILD,...await labelPreviousAnswer(env,ref)});
    }
    if (action==='complete-answered-cards') return json({build:BUILD,...await reconcileAnsweredSupportCards(env)});
    return json({ok:false,error:'Unknown action'},400);
  }

  if (url.pathname === "/admin/members") {
    const ago = (ms) => new Date(Date.now() - ms).toISOString();
    const one = async (sql, ...args) => {
      try {
        const q = env.DB.prepare(sql);
        const r = await (args.length ? q.bind(...args) : q).first();
        return r ? Number(Object.values(r)[0]) || 0 : 0;
      } catch {
        return null;
      }
    };
    const todayTehran = businessDate();
    const todayStartUtc = new Date(todayTehran + 'T00:00:00+03:30').toISOString();
    const newToday = await one('SELECT COUNT(*) FROM user_state WHERE source_first_seen >= ?', todayStartUtc);
    const M = 60000, H = 60 * M, D = 24 * H;
    const act = (ms) => one(
      `SELECT COUNT(*) FROM user_state WHERE blocked_at IS NULL AND last_interaction_at >= ?`, ago(ms));
    const fresh = (ms) => one(`SELECT COUNT(*) FROM user_state WHERE source_first_seen >= ?`, ago(ms));
    const [total, blocked, blocked7, m5, m15, h1, h24, d7, d30, n24, n7, n30, subs, digestOff] =
      await Promise.all([
        one(`SELECT COUNT(*) FROM user_state`),
        one(`SELECT COUNT(*) FROM user_state WHERE blocked_at IS NOT NULL`),
        one(`SELECT COUNT(*) FROM user_state WHERE blocked_at >= ?`, ago(7 * D)),
        act(5 * M), act(15 * M), act(H), act(D), act(7 * D), act(30 * D),
        fresh(D), fresh(7 * D), fresh(30 * D),
        one(`SELECT COUNT(*) FROM econ_subscriber WHERE subscribed = 1`),
        one(`SELECT COUNT(*) FROM econ_subscriber WHERE digest_off = 1`),
      ]);
    return json({
      ok: true,
      build: BUILD,
      now_utc: new Date().toISOString(),
      users: {
        total,
        blocked,
        reachable: total === null || blocked === null ? null : total - blocked,
      },
      active_not_blocked: {
        last_5m: m5, last_15m: m15, last_1h: h1,
        last_24h: h24, last_7d: d7, last_30d: d30,
      },
      today_tehran_date: todayTehran,
      new_users: { today_tehran: newToday, last_24h: n24, last_7d: n7, last_30d: n30 },
      blocked_last_7d: blocked7,
      econ: { alert_subscribers: subs, digest_off: digestOff },
    });
  }

  if (url.pathname === "/admin/usage") {
    const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 365);
    // ?top=N فهرستِ تک‌به‌تک را کوتاه می‌کند (۰ یعنی هیچ). لازم است چون
    // خواندنِ این گزارش از راهِ لاگِ ورک‌فلو است و لاگ سقفِ حجم دارد:
    // با چهل ردیف، خلاصه‌ی بالای پاسخ از تهِ لاگ بیرون می‌افتد.
    const topRaw = url.searchParams.get("top");
    const top = topRaw === null ? 40 : Math.min(Math.max(Number(topRaw) || 0, 0), 100);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const one = async (sql, ...args) => {
      try {
        const r = await env.DB.prepare(sql).bind(...args).first();
        return r ? Number(Object.values(r)[0]) || 0 : 0;
      } catch {
        return null;
      }
    };
    const many = async (sql, ...args) => {
      try {
        const r = await env.DB.prepare(sql).bind(...args).all();
        return r.results || [];
      } catch {
        return [];
      }
    };

    const [items, families, aiCount, aiUsers, econSubs, econOn, leadKinds,
           tickets, mentoring, activeWeek, activeMonth, totalUsers, reqTotal] =
      await Promise.all([
        top === 0 ? [] : many(
          `SELECT content_id AS id, COUNT(*) AS n, COUNT(DISTINCT telegram_user_id) AS people
             FROM content_requests WHERE created_at >= ?
            GROUP BY content_id ORDER BY n DESC LIMIT ?`, since, top),
        // خانواده‌ها از پیشوندِ کد درمی‌آیند، چون کدها از همان روز اول
        // با همین قاعده ساخته شده‌اند (BOOK_..., INTRO_P..., EXPERT_...).
        many(
          `SELECT CASE
                    WHEN content_id LIKE 'BOOK_00%'      THEN 'کتاب من (ذهن ثروتمند)'
                    WHEN content_id LIKE 'BOOK_%'        THEN 'کتابخانه'
                    WHEN content_id LIKE 'INTRO_%'       THEN 'دوره مقدماتی'
                    WHEN content_id LIKE 'EMOTIONAL_%'   THEN 'هوش هیجانی'
                    WHEN content_id LIKE 'EXPERT_%'      THEN 'اکسپرت'
                    WHEN content_id LIKE 'PSY_VOICE_%'   THEN 'ویس روانشناسی'
                    WHEN content_id LIKE 'LIVE_TRADE_%'  THEN 'لایو ترید'
                    WHEN content_id LIKE 'COURSE_%'      THEN 'معرفی دوره‌ها'
                    WHEN content_id LIKE 'TRUSTED_BROKER%' THEN 'بروکر معتمد'
                    ELSE 'سایر'
                  END AS family,
                  COUNT(*) AS n, COUNT(DISTINCT telegram_user_id) AS people
             FROM content_requests WHERE created_at >= ?
            GROUP BY family ORDER BY n DESC`, since),
        one(`SELECT COUNT(*) FROM ai_log WHERE created_at >= ?`, since),
        one(`SELECT COUNT(DISTINCT telegram_user_id) FROM ai_log WHERE created_at >= ?`, since),
        one(`SELECT COUNT(*) FROM econ_subscriber`),
        one(`SELECT COUNT(*) FROM econ_subscriber WHERE subscribed = 1`),
        many(`SELECT request_type AS kind, COUNT(*) AS n FROM leads
               WHERE created_at >= ? GROUP BY request_type ORDER BY n DESC`, since),
        one(`SELECT COUNT(*) FROM support_tickets WHERE created_at >= ?`, since),
        one(`SELECT COUNT(*) FROM mentoring_intake WHERE received_at >= ?`, since),
        one(`SELECT COUNT(*) FROM user_state WHERE last_interaction_at >= ?`,
            new Date(Date.now() - 7 * 86400000).toISOString()),
        one(`SELECT COUNT(*) FROM user_state WHERE last_interaction_at >= ?`, since),
        one(`SELECT COUNT(*) FROM user_state`),
        one(`SELECT COUNT(*) FROM content_requests WHERE created_at >= ?`, since),
      ]);

    return json({
      ok: true,
      build: BUILD,
      window_days: days,
      since,
      users: { total: totalUsers, active_7d: activeWeek, active_window: activeMonth },
      content: { total_requests: reqTotal, by_family: families, top_items: items },
      econ_app: { subscribers_total: econSubs, alerts_on: econOn },
      ai_assistant: { questions: aiCount, people: aiUsers },
      leads: leadKinds,
      support_tickets: tickets,
      mentoring_forms: mentoring,
    });
  }

  /**
   * یک تکه از اعلانِ تعطیلیِ بانکی - همان شکلِ /admin/econ-digest.
   *
   * اگر امروز تعطیل نباشد بی‌درنگ برمی‌گردد، پس ورک‌فلو می‌تواند هر روز
   * صدایش بزند بدونِ اینکه لازم باشد خودش تقویم را بشناسد.
   */
  if(url.pathname==='/admin/econ-holiday') {
    const date=url.searchParams.get('date')||businessDate(),gate=digestWindow(new Date(),date);
    if(!gate.allowed)return json({ok:true,build:BUILD,skipped:gate.reason,expired:gate.reason.startsWith('expired'),business_date:date,done:false});
    const of=Number(url.searchParams.get('shards'))||0,index=Number(url.searchParams.get('shard'))||0;
    return json({ok:true,build:BUILD,business_date:date,...await runHolidayNotice(env,new Date(),of>1?{of,index}:null)});
  }

  // اطلاعیه‌ی موردی: وضعیت، و کلیدِ روشن/خاموش.
  //
  // خواندنِ بی‌پارامتر چیزی را عوض نمی‌کند و متنِ کامل را نشان می‌دهد،
  // تا پیش از روشن کردن بشود دید چه چیزی قرار است برود.
  if (url.pathname === "/admin/econ-notice") {
    const state = (url.searchParams.get("state") || "").toLowerCase();
    if (state === "on" || state === "off") await writeConfig(env, NOTICE_FLAG, state);
    const ref = digestRef();
    let progress = null;
    try {
      progress = await greetAudienceStats(env, "notice", ref);
      progress.pending = Math.max(
        0,
        progress.total - progress.blocked - progress.opted_out - progress.sent_today
      );
    } catch {
      progress = null;
    }
    return json({
      ok: true,
      build: BUILD,
      notice: {
        enabled: String(await readConfig(env, NOTICE_FLAG).catch(() => "")).toLowerCase() === "on",
        today: ref,
        active_today: NOTICE_DATES.includes(ref),
        dates: NOTICE_DATES,
        // متنِ امروز - و اگر امروز روزِ اطلاعیه نباشد، فهرستِ همه‌ی
        // متن‌ها تا پیش از رفتن قابلِ بازبینی باشد.
        text: noticeTextFor(ref),
        // اگر امروز فورواردِ یک پستِ کانال است.
        forward: noticeForwardFor(ref),
        texts: NOTICES,
        progress,
      },
    });
  }

  /** یک تکه از اطلاعیه - همان شکلِ /admin/econ-digest. */
  /**
   * پیش‌نمایشِ اطلاعیه - فقط برای مدیر.
   *
   * چرا لازم شد: اطلاعیه به هفده هزار نفر می‌رود و برگشت‌پذیر نیست.
   * پیش از این تنها راهِ دیدنِ شکلِ واقعیِ پیام، فرستادنش به همه بود.
   *
   * همان build که به همه می‌رسد اینجا هم ساخته می‌شود - متن و دکمه،
   * عیناً - پس چیزی که مدیر می‌بیند همان چیزی است که بقیه می‌بینند.
   *
   * دفترِ ارسال دست نمی‌خورد: این یک claim نیست، پس ارسالِ اصلی بعداً
   * از این پیام اثر نمی‌گیرد و هیچ‌کس به‌خاطرِ پیش‌نمایش از قلم
   * نمی‌افتد.
   */
  if (url.pathname === "/admin/live-trade-campaign") {
    const me = await memberFetch(env, "https://api.telegram.org/bot" + env.BOT_TOKEN + "/getMe").then((r) => r.json());
    if (!me.ok) return json({ ok: false, error: "getMe failed" }, 502);
    const links = await campaignLinks(env);
    return json({ ok: true, build: BUILD, active: liveCampaignActive(),
      starts_at: LIVE_START, expires_at: LIVE_END, text: LIVE_TEXT,
      channel: links.TG_CHANNEL,
      link: "https://t.me/" + me.result.username + "?start=" + LIVE_PAYLOAD });
  }

  if (url.pathname === "/admin/market-close-notice") {
    const state = (url.searchParams.get("state") || "").toLowerCase();
    if (state === "on" || state === "off") await writeConfig(env, MARKET_CLOSE_APPROVAL_FLAG, state);
    const approved = String(await readConfig(env, MARKET_CLOSE_APPROVAL_FLAG).catch(() => "")).toLowerCase() === "on";
    const date = url.searchParams.get("date") || EARLY_CLOSE_DATE;
    return json({ ok: true, build: BUILD, date, approved, notice: marketCloseNotice(date),
      source: "https://fa.wmmarkets.com/market-holiday/", server_utc_offset: "+02:00",
      closes: EARLY_CLOSES.map((item) => ({ name: item.name, server: item.serverTime, tehran: closeTimeInTehran(item.serverTime) })) });
  }

  if (url.pathname === "/admin/membership") {
    const id = url.searchParams.get("user_id") || OWNER_ID;
    const member = await checkChannelMembership(env, id);
    const me = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/getMe").then((r) => r.json());
    const bot = me?.ok ? await checkChannelMembership(env, me.result.id) : { member: false, reason: "unavailable" };
    return json({ ok: true, build: BUILD, policy: "strict-no-exemptions", checked_user: id, membership: member, bot_channel: bot });
  }

  if (url.pathname === "/admin/dow-notice-20261216" || url.pathname === "/admin/goals-notice-20261223") {
    if (!["GET","POST"].includes(request.method)) return json({ok:false},405);
    const q=url.searchParams;
    const message=request.method==="POST" ? await unpackNotice(env,q.get("id"),q.get("chunk")) : undefined;
    const sendNotice = url.pathname === "/admin/goals-notice-20261223" ? goalsNotice : dowNotice;
    const {started,job}=await sendNotice(env,message);
    if (!job) return json({ok:true,build:BUILD,status:"absent",started:false});
    if (started) await dispatchWorkflow(env,"telegram-broadcast-fast.yml");
    const {status,total,sent,skipped,blocked,failed,uncertain,messages_sent,started_at,cooldown_until}=job;
    return json({ok:true,build:BUILD,started,status,total,sent,skipped,blocked,failed,uncertain,messages_sent,started_at,cooldown_until,sampled_at:Date.now()});
  }
  if (url.pathname === "/admin/ssprox-release-start") {
    const {started, job} = await approvedRelease(env,request.method === "POST");
    if (!job) return json({ok:false,build:BUILD});
    if (started) await dispatchWorkflow(env,"telegram-broadcast-fast.yml");
    const {status,total,sent,skipped,blocked,failed,uncertain,messages_sent} = job;
    return json({ok:true,build:BUILD,started,status,total,sent,skipped,blocked,failed,uncertain,messages_sent});
  }
  if (url.pathname === "/admin/books-2027") {
    if (!env.ADMIN_KEY || request.headers.get("x-admin-key") !== env.ADMIN_KEY) return json({ok:false},403);
    if (request.method==="GET" && url.searchParams.get("action")==="return-status") return json(await returnStatus(env));
    if (request.method==="GET") return json(await launchBooks(env,false));
    if (request.method!=="POST") return json({ok:false},405);
    const action=url.searchParams.get("action");
    if(action==="restyle-return") return json(await restyleReturn(env,url.searchParams.get("shard"),url.searchParams.get("probe")==="1"));
    if(action==="launch") return json(await launchBooks(env,true));
    if(action==="report") return json({sent:await sendCampaignReport(env)});
    return json({ok:false},400);
  }
  if (url.pathname === "/admin/book-preview") {
    if (!env.ADMIN_KEY || request.headers.get("x-admin-key") !== env.ADMIN_KEY) return json({ok:false},403);
    if (!["GET","POST"].includes(request.method)) return json({ok:false},405);
    return json(await bookPreview(env, request.method === "POST", url.searchParams.get("replay"), url.searchParams.get("stage")));
  }
  if (url.pathname === "/admin/ssprox-release-preview") {
    if (!['GET', 'POST'].includes(request.method)) return json({ ok: false }, 405);
    const result = request.method === 'POST'
      ? await sendReleaseOwnerPreview(env) : await releasePreviewStatus(env);
    return json({ ok: result.state === 'complete', build: BUILD, ...result });
  }

  if (url.pathname === "/admin/notice-preview") {
    if (!env.BOT_TOKEN) return json({ ok: false, error: "BOT_TOKEN تنظیم نشده" }, 503);
    // Explicit text previews always target the registered owner only.
    // They bypass dated notices, buttons, forwarding, and all audience queues.
    if (url.searchParams.has("text")) {
      const text = url.searchParams.get("text");
      if (!text || text.length > 4096 || url.searchParams.has("link")) {
        return json({ ok: false, error: "Invalid preview text" }, 400);
      }
      try {
        const res = await memberFetch(env, "https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: OWNER_ID, text }),
        });
        const body = await res.json();
        return json({
          ok: !!(body && body.ok), build: BUILD, to: OWNER_ID,
          message_id: body && body.ok ? body.result.message_id : null,
          chars: text.length,
          error: body && body.ok ? null : (body && body.description) || "Unknown response",
        }, body && body.ok ? 200 : 502);
      } catch {
        return json({ ok: false, error: "Telegram preview request failed" }, 502);
      }
    }
    const ref = (url.searchParams.get("date") || digestRef()).slice(0, 10);
    // فوروارد از کانال: یا لینکِ مستقیم (?link=...) برای آزمودنِ یک پست
    // پیش از گذاشتنش در notices.js، یا اطلاعیه‌ی فورواردیِ آن روز. فقط به
    // مدیر می‌رود.
    const link = url.searchParams.get("link");
    const fwd = link ? parsePostLink(link) : noticeForwardFor(ref);
    // متن + فوروارد: همان ترتیبی که اعضا می‌بینند - اول متن، بعد پست.
    const both = !link && fwd ? noticeTextFor(ref) : null;
    let textSent = null;
    if (both) {
      const tr = await memberFetch(env, "https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: OWNER_ID, text: both }),
      }).then((r) => r.json()).catch((e) => ({ ok: false, description: String(e && e.message) }));
      textSent = !!(tr && tr.ok);
      if (!textSent) {
        return json({ ok: false, build: BUILD, date: ref, step: "text", error: (tr && tr.description) || "پاسخ نامعلوم" }, 502);
      }
    }
    if (link && !fwd) {
      return json({ ok: false, build: BUILD, error: "لینک پست نامعتبر است؛ شکلش t.me/<کانال>/<شماره> است" }, 400);
    }
    if (fwd) {
      try {
        const res = await memberFetch(env, "https://api.telegram.org/bot" + env.BOT_TOKEN + "/forwardMessage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: OWNER_ID, from_chat_id: fwd.from_chat_id, message_id: fwd.message_id }),
        });
        const body = await res.json();
        return json({
          ok: !!(body && body.ok),
          build: BUILD,
          date: link ? null : ref,
          kind: both ? "text+forward" : "forward",
          text_sent: textSent,
          chars: both ? both.length : null,
          from: fwd.from_chat_id,
          message_id: fwd.message_id,
          to: OWNER_ID,
          // نوعِ پیام، تا معلوم شود همان پستِ درست است.
          media: body && body.result
            ? Object.keys(body.result).filter((k) => ["audio", "voice", "video", "document", "photo", "text", "video_note", "animation"].includes(k))
            : null,
          error: body && body.ok ? null : (body && body.description) || "پاسخ نامعلوم",
        });
      } catch (err) {
        return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
      }
    }
    const text = noticeTextFor(ref);
    if (!text) {
      return json({ ok: false, build: BUILD, date: ref, error: "برای این روز اطلاعیه‌ای نیست" }, 404);
    }
    const btn = noticeButtonFor(ref);
    const payload = {
      chat_id: OWNER_ID,
      text,
      ...(btn
        ? { reply_markup: { inline_keyboard: [[{ text: btn.label, url: btn.url, style: "success" }]] } }
        : {}),
    };
    try {
      const res = await memberFetch(env, "https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      return json({
        ok: !!(body && body.ok),
        build: BUILD,
        date: ref,
        to: OWNER_ID,
        has_button: !!btn,
        button: btn,
        chars: text.length,
        // توضیحِ خطای تلگرام، اگر بود - بدونِ آن «ok:false» چیزی
        // نمی‌گوید و باید کورکورانه حدس زد.
        error: body && body.ok ? null : (body && body.description) || "پاسخ نامعلوم",
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 502);
    }
  }

  if (url.pathname === "/admin/econ-notice-drain") {
    const force = url.searchParams.get("force") === "1";
    const of = Number(url.searchParams.get("shards")) || 0;
    const index = Number(url.searchParams.get("shard")) || 0;
    const shard = of > 1 ? { of, index } : null;
    const r = force
      ? await runNotice(env, new Date(), shard, { campaignDriver: url.searchParams.get("driver") === "1" })
      : await drainNotice(env, new Date(), shard);
    return json({ ok: true, build: BUILD, ...r });
  }

  /**
   * یک تکه از سلامِ دوشنبه - همان شکلِ /admin/econ-digest.
   *
   * چرا لازم شد: کرانِ هر پنج دقیقه تک‌رشته‌ای است و ۴۵ پیام در هر تیک
   * می‌فرستد؛ برای سیزده هزار نفر یعنی حدود بیست‌وسه ساعت. خلاصه‌ی صبح
   * دقیقاً به همین دلیل سریع می‌رود نه با کران، بلکه با ورک‌فلویی که
   * این شکل اندپوینت را با شش کارگرِ موازی صدا می‌زند. سقف در هر
   * فراخوانی است نه در روز، پس هر درخواستِ تازه بودجه‌ی تازه می‌گیرد.
   */
  if (url.pathname === "/admin/econ-greet-drain") {
    const force = url.searchParams.get("force") === "1";
    const of = Number(url.searchParams.get("shards")) || 0;
    const index = Number(url.searchParams.get("shard")) || 0;
    const shard = of > 1 ? { of, index } : null;
    const r = force
      ? await runWeeklyGreeting(env, new Date(), shard)
      : await drainWeeklyGreeting(env, new Date(), shard);
    return json({ ok: true, build: BUILD, ...r });
  }

  /**
   * فهرستِ اسمِ متغیرهایی که ورکر می‌بیند - فقط اسم، هیچ مقداری.
   *
   * چرا لازم شد: «گذاشتم» و «ورکر می‌بیندش» دو چیزند، و وقتی از هم جدا
   * می‌افتند هیچ راهی برای فهمیدنش نبود جز حدس زدن. اینجا خودِ ورکر
   * می‌گوید چه چیزی به دستش رسیده.
   *
   * مقدارها هرگز برنمی‌گردند - فقط اسم و طولِ رشته، که برای تشخیصِ
   * فاصله‌ی اضافی یا مقدارِ نصفه کافی است و خودِ راز را لو نمی‌دهد.
   */
  if (url.pathname === "/admin/env-names") {
    const names = Object.keys(env || {})
      .sort()
      .map((k) => {
        const v = env[k];
        if (typeof v === "string") return k + " (متن، " + v.length + " کاراکتر)";
        if (v && typeof v === "object") return k + " (اتصال)";
        return k + " (" + typeof v + ")";
      });
    return json({ ok: true, build: BUILD, names });
  }

  /**
   * آزمونِ روشن کردنِ ورک‌فلو از داخلِ ورکر.
   *
   * بدونِ این، تنها راهِ فهمیدنِ اینکه توکن درست کار می‌کند، منتظرِ
   * فردا صبح ماندن بود - و اگر کار نمی‌کرد، یک روزِ دیگر تأخیر.
   *
   * اجرای واقعیِ ورک‌فلو را شروع می‌کند، که بی‌ضرر است: کارِ امروز تمام
   * شده و ورک‌فلو با یک دورِ ارزان می‌فهمد چیزی نمانده.
   */
  /**
   * چرا هشدار نرفت - بدون حدس.
   *
   * یک کاربر گزارش داد که خلاصه‌ی صبح می‌رسد ولی هشدارِ «پنج دقیقه قبل
   * از خبر» هیچ‌وقت نیامده. برای تشخیص، سه چیز لازم بود که هیچ‌کدام از
   * بیرون دیده نمی‌شد: آیا اصلاً هشداری رفته، آیا همین حالا خبری در
   * بازه هست، و دفترِ ارسال چه می‌گوید.
   *
   * فقط می‌خواند و هیچ پیامی نمی‌فرستد.
   */
  if (url.pathname === "/admin/econ-alerts") {
    const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 7, 1), 30);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    try {
      // دفترِ ارسال، به تفکیکِ نوع. بدونِ این، «۱۷ هزار پیام رفت» هم با
      // «هشدارها کار می‌کنند» سازگار است هم با «فقط خلاصه رفته».
      const log = await env.DB.prepare(
        `SELECT kind, COUNT(*) AS n, MAX(sent_at) AS last
           FROM econ_sent_log INDEXED BY idx_econ_sent_at WHERE sent_at >= ? GROUP BY kind ORDER BY n DESC`
      ).bind(since).all();

      // مشترکینِ فعال، به تفکیکِ فاصله‌ی انتخابی.
      const byMin = await env.DB.prepare(
        `SELECT alert_minutes AS m, COUNT(*) AS n FROM econ_subscriber
          WHERE subscribed = 1 GROUP BY alert_minutes ORDER BY m`
      ).all();

      // و حالا سؤالِ اصلی: هر خبر به چند نفر رسید؟
      //
      // «۱۲ هزار هشدار در دو هفته» هم با «همه می‌گیرند» سازگار است هم
      // با «همیشه همان چند صد نفرِ اول». تفکیک به خبر این دو را از هم
      // جدا می‌کند: اگر هر خبر حدودِ بودجه‌ی یک تیک باشد و نه نزدیکِ
      // تعدادِ مشترکین، یعنی فهرست هیچ‌وقت تا آخر پیموده نشده.
      //
      // span_min هم همین را از سمتِ زمان می‌گوید: چند دقیقه طول کشید،
      // یعنی چند تیکِ پنج‌دقیقه‌ای فرصت داشت.
      const byRef = await env.DB.prepare(
        `SELECT ref, COUNT(*) AS n, MIN(sent_at) AS first, MAX(sent_at) AS last
           FROM econ_sent_log
          WHERE sent_at >= ? AND kind = 'alert'
          GROUP BY ref ORDER BY last DESC LIMIT 20`
      ).bind(since).all();

      // همان بازه‌ای که خودِ جارو می‌خواند، با همان فیلترِ ارز.
      const rows = await readEventsRange(env, dayOffset(-1), dayOffset(1));
      const usd = filterByCurrencies(rows, DEFAULT_CURRENCIES);
      const window = usd
        .filter((e) => e.date && e.time)
        .map((e) => ({
          at: e.date + " " + e.time,
          cur: e.currency,
          imp: e.importance,
          status: e.status || "",
          left_min: etMinutesUntilNow(e.date, e.time),
          title: e.event,
        }))
        .filter((e) => e.left_min > -240 && e.left_min < 1440)
        .sort((a, b) => a.left_min - b.left_min);

      return json({
        ok: true,
        build: BUILD,
        now_utc: new Date().toISOString(),
        window_days: days,
        // اگر alert اینجا نباشد یا عددش صفر باشد، مسیرِ هشدار اصلاً کار
        // نمی‌کند - و بقیه‌ی حدس‌ها بی‌معنی‌اند.
        sent_by_kind: (log.results || []).map((r) => ({
          kind: r.kind, n: r.n, last: r.last,
        })),
        subscribers_by_minutes: (byMin.results || []).map((r) => ({
          minutes: r.m, n: r.n,
        })),
        subscribers_total: (byMin.results || []).reduce((a, r) => a + (r.n || 0), 0),
        // هر خبر به چند نفر رسید، و در چند دقیقه.
        alerts_by_event: (byRef.results || []).map((r) => ({
          ref: r.ref,
          recipients: r.n,
          first: r.first,
          last: r.last,
          span_min: r.first && r.last
            ? Math.round((Date.parse(r.last) - Date.parse(r.first)) / 60000)
            : 0,
        })),
        // خبرهای دلاریِ دور و برِ حالا، با فاصله‌شان تا این لحظه.
        // عددِ منفی یعنی گذشته.
        usd_window: window,
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 500);
    }
  }

  /**
   * نقشه‌ی اجرای کوئری‌های سنگین - از زبانِ خودِ SQLite.
   *
   * ─── چرا این و نه استدلال ─────────────────────────────────────
   *
   * اندازه‌گیریِ ۸ اکتبر: شش شکلِ کوئریِ مخاطب ۸۷ میلیون ردیف در هفت
   * روز خواندند - ۸۷٪ کلِ مصرفِ D1 - و هر فراخوانی حدودِ ۱۶٬۹۸۰ ردیف،
   * یعنی تقریباً کلِ جدولِ کاربران، برای پیدا کردنِ ۴۵ نفر.
   *
   * کامنتِ خودِ کد می‌گوید «> ? مستقیم از ایندکس استفاده می‌کند». داده
   * می‌گوید نمی‌کند. یکی از این دو غلط است و استدلال نمی‌تواند تعیین
   * کند کدام - این کار را فقط EXPLAIN QUERY PLAN می‌کند.
   *
   * دفعه‌ی قبل بهینه‌سازی بر اساسِ همان استدلال انجام شد و هفت روز داده
   * نشان داد هیچ اثری نداشت. این مسیر جای آن حدس را می‌گیرد.
   *
   * فقط EXPLAIN و COUNT - هیچ ردیفی عوض نمی‌شود و هیچ داده‌ی شخصی
   * برنمی‌گردد.
   */
  if (url.pathname === "/admin/d1-plan") {
    // `col` یعنی شکلِ تازه - شرطِ «قبلاً گرفته» از ستونِ خودِ ردیف. با
    // آن، ایندکس دیگر COVERING نیست (ستون در ایندکس نیست، پس ردیف هم
    // خوانده می‌شود) و این عمدی است: ایندکس زدن روی آن ستون یعنی یک
    // نوشتنِ اضافه برای هر پیام، که کلِ صرفه را از بین می‌برد. چیزی که
    // باید بماند، پرشِ محدوده و نبودنِ temp B-tree است.
    const AUDIENCE = (cursor, shardN, col) =>
      `SELECT u.telegram_user_id AS telegram_user_id,
              u.telegram_user_id AS chat_id
         FROM user_state u
        WHERE ` +
      (cursor ? `u.telegram_user_id > ? AND ` : ``) +
      (shardN ? `CAST(u.telegram_user_id AS INTEGER) % 6 = 0 AND ` : ``) +
      `u.blocked_at IS NULL
          AND NOT EXISTS (
                SELECT 1 FROM econ_subscriber s
                 WHERE s.telegram_user_id = u.telegram_user_id
                   AND s.digest_off = 1)
          ` +
      (col
        ? `AND (u.sent_digest IS NULL OR u.sent_digest <> ?)`
        : `AND NOT EXISTS (
                SELECT 1 FROM econ_sent_log l
                 WHERE l.kind = ? AND l.ref = ?
                   AND l.telegram_user_id = u.telegram_user_id)`) +
      `
        ORDER BY u.telegram_user_id
        LIMIT ?`;

    const plan = async (label, sql, binds) => {
      try {
        const r = await env.DB.prepare("EXPLAIN QUERY PLAN " + sql).bind(...binds).all();
        return { label, steps: (r.results || []).map((x) => x.detail) };
      } catch (err) {
        return { label, error: String(err && err.message) };
      }
    };

    try {
      const counts = {};
      for (const t of ["user_state", "econ_subscriber", "econ_sent_log", "econ_events"]) {
        const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ` + t).first().catch(() => null);
        counts[t] = row ? row.n : null;
      }

      // ایندکس‌هایی که واقعاً روی این جدول‌ها نشسته‌اند. «باید باشد» و
      // «هست» دو چیزند؛ مهاجرت‌ها یکی‌یکی اضافه شده‌اند.
      const idx = await env.DB.prepare(
        `SELECT name, tbl_name, sql FROM sqlite_master
          WHERE type = 'index'
            AND tbl_name IN ('user_state','econ_subscriber','econ_sent_log','econ_events')
          ORDER BY tbl_name, name`
      ).all();

      return json({
        ok: true,
        build: BUILD,
        counts,
        indexes: (idx.results || []).map((r) => ({
          table: r.tbl_name, name: r.name, sql: r.sql || "(خودکار)",
        })),
        plans: [
          // شکلِ تازه - همان چیزی که از فردا واقعاً اجرا می‌شود.
          await plan("مخاطبِ تازه: ستون، نشانگر، تکه", AUDIENCE(true, true, true), ["0", "2026-10-09", 45]),
          await plan("مخاطبِ تازه: ستون، بی‌تکه", AUDIENCE(true, false, true), ["0", "2026-10-09", 45]),
          // و شکلِ قدیمی، که فقط برای تاریخ‌های پیش از جابه‌جایی می‌ماند.
          await plan("مخاطبِ قدیمی: دفترِ ارسال", AUDIENCE(true, true, false), ["0", "digest", "2026-10-07", 45]),
          await plan(
            "مشترکینِ هشدار: صفحه‌بندی‌شده",
            `SELECT s.* FROM econ_subscriber s
              WHERE s.subscribed = 1
                AND CAST(s.telegram_user_id AS INTEGER) % 6 = 0
                AND s.telegram_user_id > ?
              ORDER BY s.telegram_user_id LIMIT ?`,
            ["0", 120]
          ),
        ],
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message) }, 500);
    }
  }

  /**
   * خودآزمایِ ثبتِ پیام‌های روزانه - روی خودِ D1، نه دیتابیسِ ساختگی.
   *
   * ─── چرا لازم شد ──────────────────────────────────────────────
   *
   * ثبتِ پیام‌های روزانه از ردیفِ econ_sent_log رفت روی ستونِ خودِ
   * کاربر. تست دارد، ولی تستش با دیتابیسِ ساختگی است - و این مسیر
   * اولین بارِ واقعی‌اش فردا ۷:۳۰ صبح برای ۱۵٬۸۹۳ نفر است. اگر جایی
   * اشتباه باشد که تستِ ساختگی نگیرد، نتیجه یکی از این دو است: هیچ‌کس
   * خلاصه نمی‌گیرد، یا همه دو بار می‌گیرند. هیچ‌کدام را نباید صبح
   * فهمید.
   *
   * ─── چرا بی‌خطر است ──────────────────────────────────────────
   *
   * فقط ردیفِ خودِ مدیر را لمس می‌کند، و با یک `ref` که هیچ ارسالِ
   * واقعی‌ای هرگز نخواهد داشت (سالِ ۹۹۹۹). پس نه پیامی می‌رود، نه
   * ثبتِ کسی عوض می‌شود، و در پایان همان ردیف به حالتِ اولش
   * برمی‌گردد. جمعاً چند نوشتن.
   */
  if (url.pathname === "/admin/day-claim-selftest") {
    // تاریخی که هیچ‌وقت رفِ یک ارسالِ واقعی نیست - پس برخوردی ممکن
    // نیست - ولی از روزِ جابه‌جایی بزرگ‌تر است، پس مسیرِ ستون را
    // می‌گیرد؛ یعنی همان چیزی که فردا اجرا می‌شود.
    const REF_A = "9999-01-01";
    const REF_B = "9999-01-02";
    const me = String(OWNER_ID);
    const col = dayColumn("digest", REF_A);
    const steps = [];
    const say = (name, got, want) =>
      steps.push({ step: name, got, want, ok: JSON.stringify(got) === JSON.stringify(want) });

    try {
      if (!col) {
        return json({ ok: false, build: BUILD, error: "dayColumn ستونی نداد - مرزِ تاریخ را ببین" }, 500);
      }
      await ensureSubscriberSchema(env);

      // همان شرطی که کوئریِ مخاطب برای «قبلاً گرفته یا نه» می‌گذارد،
      // ولی فقط روی یک ردیف.
      const visible = async (ref) => {
        const r = await env.DB
          .prepare(
            `SELECT telegram_user_id FROM user_state
              WHERE telegram_user_id = ?
                AND blocked_at IS NULL
                AND (` + col + ` IS NULL OR ` + col + ` <> ?)`
          )
          .bind(me, String(ref))
          .first();
        return !!r;
      };
      const stored = async () => {
        const r = await env.DB
          .prepare(`SELECT ` + col + ` AS v FROM user_state WHERE telegram_user_id = ?`)
          .bind(me)
          .first();
        return r ? r.v : null;
      };

      const was = await stored();

      say("پیش از ثبت، در صفِ ارسال دیده می‌شود", await visible(REF_A), true);
      say("ثبتِ اول برنده", await claimDay(env, col, REF_A, me), true);
      say("ستون همان ref را گرفت", await stored(), REF_A);
      say("بعد از ثبت، از صف بیرون است", await visible(REF_A), false);
      say("ثبتِ دومِ همان ref بازنده - پیام دو بار نمی‌رود", await claimDay(env, col, REF_A, me), false);

      // حالتِ هر روزه: ستون رفِ دیروز را دارد و امروز باید دوباره
      // قابلِ ثبت باشد. اگر این نشود، فردا هیچ‌کس خلاصه نمی‌گیرد.
      say("رفِ روزِ بعد روی همان ستون ثبت می‌شود", await claimDay(env, col, REF_B, me), true);
      say("و ستون تاریخِ تازه را دارد", await stored(), REF_B);

      // پس گرفتن - همان مسیری که وقتی ارسال به تلگرام نرسد طی می‌شود.
      await unclaimDay(env, col, REF_B, me);
      say("پس گرفتن ستون را خالی کرد", await stored(), null);
      say("و دوباره در صف است", await visible(REF_B), true);

      // و کلِ کوئریِ مخاطب، با همان رفِ آزمایشی: باید بی‌خطا اجرا شود
      // و چون هیچ‌کس این ref را نگرفته، ردیف برگرداند.
      const aud = await listPendingAudience(env, "digest", REF_A, 3, null, null);
      say("کوئریِ کاملِ مخاطب با مسیرِ ستون اجرا می‌شود", aud.length > 0, true);

      // ردیف را به همان حالتی که بود برگردان.
      if (was === null || was === undefined) {
        await unclaimDay(env, col, REF_A, me).catch(() => {});
        await env.DB
          .prepare(`UPDATE user_state SET ` + col + ` = NULL WHERE telegram_user_id = ?`)
          .bind(me)
          .run();
      } else {
        await env.DB
          .prepare(`UPDATE user_state SET ` + col + ` = ? WHERE telegram_user_id = ?`)
          .bind(String(was), me)
          .run();
      }
      say("ردیفِ مدیر به حالتِ اولش برگشت", await stored(), was === undefined ? null : was);

      const failed = steps.filter((s) => !s.ok);
      return json({
        ok: failed.length === 0,
        build: BUILD,
        column: col,
        // هیچ آیدی‌ای برنمی‌گردد - این پاسخ از لاگِ یک ورک‌فلوی عمومی
        // خوانده می‌شود.
        passed: steps.length - failed.length,
        failed: failed.length,
        steps,
      });
    } catch (err) {
      return json({ ok: false, build: BUILD, error: String(err && err.message), steps }, 500);
    }
  }


  // ─── گواهیِ دانشجو: مسیرهای ورک‌فلوی رندر ────────────────────────────
  //
  // همه پشتِ کلیدِ مدیرند. نام و عکس فقط از اینجا رد می‌شوند و هیچ‌کدام
  // در لاگ چاپ نمی‌شوند (ریپو و لاگِ ورک‌فلو عمومی است).
  //
  // POST عمداً: این مسیرها وضعیت را عوض می‌کنند، و ops-probe فقط GET
  // می‌زند - پس نمی‌شود با یک کلیک اشتباهی درخواستی را برداشت.
  if (url.pathname === "/admin/cert-next") {
    if (request.method !== "POST") return json({ ok: false, error: "POST" }, 405);
    const job = await certClaimNext(env);
    return json({
      ok: true,
      build: BUILD,
      job: job ? { id: job.id, name: job.name, gender: job.gender } : null,
    });
  }

  if (url.pathname === "/admin/cert-asset") {
    const r = await certStreamAsset(env, url.searchParams.get("slot") || "");
    if (r.status !== 200) return json({ ok: false, error: r.error }, r.status);
    return new Response(r.body, { status: 200, headers: r.headers });
  }

  if (url.pathname === "/admin/cert-done") {
    if (request.method !== "POST") return json({ ok: false, error: "POST" }, 405);
    const id = url.searchParams.get("id") || "";
    const fitRaw = url.searchParams.get("fit") || "ok";
    const fit = ["ok", "shrunk", "overflow"].includes(fitRaw) ? fitRaw : "ok";
    const bytes = await request.arrayBuffer();
    const r = await certCompleteJob(env, id, bytes, fit);
    return json({ ok: r.status === 200, error: r.error || undefined }, r.status);
  }

  if (url.pathname === "/admin/cert-fail") {
    if (request.method !== "POST") return json({ ok: false, error: "POST" }, 405);
    const ok = await certFailJob(env, url.searchParams.get("id") || "", url.searchParams.get("code") || "other");
    return json({ ok });
  }

  if (url.pathname === "/admin/cert-sweep") {
    if (request.method !== "POST") return json({ ok: false, error: "POST" }, 405);
    const left = url.searchParams.get("fail_rendering") === "1" ? await certFailLeftovers(env) : 0;
    const r = await certSweep(env);
    return json({ ok: true, build: BUILD, failed_leftovers: left, ...r });
  }

  /**
   * یک سوال آزمایشی از دستیار - برای دیدنِ علتِ واقعیِ «متوجه منظورتون نشدم».
   *
   * چرا لازم شد: askFaq هر شکستی (کلید، سهمیه‌ی Gemini، JSON نامعتبر، پایگاه
   * دانش خالی) را به یک null تبدیل می‌کند و کاربر فقط پیامِ «متوجه
   * نشدم» می‌بیند. از بیرون هیچ‌کدام از این‌ها قابل‌تشخیص نبود.
   *
   * خروجی: فقط نام و پیامِ خطا، تعداد مدخل، و جواب. هیچ داده‌ی کاربری
   * نیست (کاربرِ ساختگی)، و چیزی ثبت نمی‌شود.
   */
  if (url.pathname === "/admin/ai-ask") {
    const q = (url.searchParams.get("q") || "").slice(0, 300);
    if (!q) return json({ ok: false, error: "q لازم است" }, 400);
    const out = { ok: true, build: BUILD, gemini_key: !!env.GEMINI_API_KEY };
    try {
      const kb = await loadKb(env);
      out.kb_rows = kb.rows.length;
      out.kb_vectors = kb.vectors.size;
      const r = await askFaq(env, { question: q, user: { id: 0, first_name: "", last_name: "" }, history: "" });
      if (!r) {
        out.result = null;
      } else {
        out.result = {
          answer: r.answer,
          needs_human: r.needsHuman,
          reason: r.reason,
          matched_kb_ids: r.matchedKbIds,
        };
      }
    } catch (err) {
      out.ok = false;
      out.error = String((err && err.message) || err).slice(0, 300);
    }
    return json(out);
  }

  /**
   * خودآزمایِ صفِ گواهی روی D1 واقعی. هیچ پیامی به تلگرام نمی‌رود و هیچ
   * درخواستِ واقعی‌ای لمس نمی‌شود: با آیدیِ مالکِ ساختگی کار می‌کند و
   * ردیف‌های خودش را در پایان پاک می‌کند.
   */
  if (url.pathname === "/admin/cert-selftest") {
    const steps = [];
    const say = (step, got, want) =>
      steps.push({ step, got, want, ok: JSON.stringify(got) === JSON.stringify(want) });
    const batches = [];
    try {
      await ensureCertSchema(env);
      const owner = "selftest-owner";
      const items = [
        { name: "آزمون یک", gender: "f" },
        { name: "آزمون دو", gender: "m" },
        { name: "آزمون سه", gender: "f" },
      ];
      const b = await certEnqueueBatch(env, { ownerId: owner, chatId: "0", messageId: 1, items });
      batches.push(b.batchId);
      let st = await certBatchStats(env, b.batchId);
      say("دسته با همه‌ی ردیف‌ها در صف می‌نشیند", [st.total, st.counts.queued], [3, 3]);
      const pos = (await env.DB.prepare(`SELECT batch_pos AS p FROM cert_jobs WHERE batch_id = ? ORDER BY rowid`).bind(b.batchId).all()).results.map((r) => r.p);
      say("ترتیبِ درج همان ترتیبِ لیست است", pos, [1, 2, 3]);

      say("لغوِ دسته برای مالکِ دیگر اثری ندارد", await certCancelBatch(env, b.batchId, "selftest-other"), 0);
      say("done از حالتِ queued ممکن نیست", await certFinishJob(env, b.ids[0], "done"), false);

      // claimNext فقط وقتی امن است که صف واقعاً خالی باشد: دسته‌ی ساختگی هم
      // در صف است، پس شرط «فقط همین سه تا» است - وگرنه ممکن بود درخواستِ
      // واقعیِ مدیر را بردارد.
      if ((await certCountActive(env)) === 3) {
        const c1 = await certClaimNext(env);
        say("claimNext اولین ردیفِ لیست را برمی‌دارد", c1 && c1.name, "آزمون یک");
        const c2 = await certClaimNext(env);
        say("و بعد دومی را (ترتیبِ لیست)", c2 && c2.name, "آزمون دو");
        say("done از rendering ممکن است", await certFinishJob(env, c1.id, "done"), true);
        say("done دوباره اثری ندارد", await certFinishJob(env, c1.id, "done"), false);
        say("لغوِ باقی‌مانده فقط ردیفِ منتظر را لغو می‌کند (نه در حال رندر را)", await certCancelBatch(env, b.batchId, owner), 1);
        st = await certBatchStats(env, b.batchId);
        say("وضعیتِ دسته", [st.counts.done, st.counts.rendering, st.counts.cancelled, st.counts.queued], [1, 1, 1, 0]);
        say("claimNext بعد از لغو چیزی نمی‌یابد", await certClaimNext(env), null);
      } else {
        steps.push({ step: "claimNext", skipped: "صف خالی نبود", ok: true });
      }
    } catch (err) {
      steps.push({ step: "استثنا", got: String(err && err.message), ok: false });
    } finally {
      for (const id of batches) {
        await env.DB.prepare(`DELETE FROM cert_jobs WHERE batch_id = ?`).bind(id).run().catch(() => {});
      }
    }
    const failed = steps.filter((s) => !s.ok);
    return json({ ok: failed.length === 0, build: BUILD, passed: steps.length - failed.length, failed: failed.length, steps });
  }

  if (url.pathname === "/admin/econ-dispatch") {
    const r = await dispatchWorkflow(env, "econ-digest.yml", {date:businessDate()});
    return json({ ok: true, build: BUILD, dispatch: r });
  }

  // کلیدهای مرحله‌ی آزادسازی تقویم از n8n: جمع‌آوری داده و تحلیل.
  //
  // هر کدام جدا روشن می‌شود، چون دو ریسک متفاوت دارند و باید بشود یکی را
  // بدون دیگری برگرداند - تحلیل فقط یک دکمه است، ولی جمع‌آوری، مالکیتِ
  // جدول رویدادها را عوض می‌کند.
  if (url.pathname === "/admin/econ-ingest" || url.pathname === "/admin/econ-explain") {
    const key = url.pathname.endsWith("ingest") ? INGEST_FLAG : EXPLAIN_FLAG;
    const state = (url.searchParams.get("state") || "").toLowerCase();
    if (state === "on" || state === "off") await writeConfig(env, key, state);

    // «الان اجرا کن»، تا لازم نباشد برای دیدن نتیجه تا سر ساعت صبر کرد.
    let ran = null;
    if (url.pathname.endsWith("ingest") && url.searchParams.get("run") === "1") {
      try {
        ran = await ingestHolidays(env);
      } catch (err) {
        ran = { error: String(err && err.message) };
      }
    }

    return json({
      ok: true,
      build: BUILD,
      econ_ingest: await ingestEnabled(env),
      econ_explain: await explainEnabled(env),
      ran,
    });
  }

  // آیا فید ForexFactory اصلاً عدد «واقعی» دارد؟
  //
  // ستون «واقعی» در جدول تقویم همیشه خالی است. طبق کامنت نود Preserve
  // Released Actuals، این فید هرگز actual نمی‌آورد و اعداد فقط از وبهوک
  // econ/actuals می‌آیند - ولی هیچ‌چیز آن وبهوک را صدا نمی‌زند. کدام
  // درست است، از بیرون قابل حدس نیست و حدس زدنش یعنی ساختن یک
  // زیرساخت کامل برای مشکلی که شاید وجود نداشته باشد.
  //
  // پس به‌جای حدس، از خودِ ورکر می‌پرسیم. فقط می‌خواند و می‌شمارد.
  if (url.pathname === "/admin/ff-probe") {
    try {
      const res = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return json({ ok: false, error: "فید پاسخ نداد: " + res.status }, 502);
      const feed = await res.json();
      const rows = Array.isArray(feed) ? feed : [];
      const usd = rows.filter((e) => e && (e.country === "USD" || e.country === "All"));
      const withActual = usd.filter((e) => String(e.actual == null ? "" : e.actual).trim());
      const past = usd.filter((e) => e.date && new Date(e.date) < new Date());

      return json({
        ok: true,
        build: BUILD,
        total: rows.length,
        usd_or_global: usd.length,
        // رویدادهایی که زمانشان گذشته: این‌ها باید actual داشته باشند.
        // اگر گذشته زیاد باشد و actual صفر، یعنی فید واقعاً نمی‌آورد.
        already_past: past.length,
        with_actual: withActual.length,
        // نام فیلدها را نشان می‌دهد تا اگر actual اسم دیگری دارد لو برود.
        sample_keys: usd.length ? Object.keys(usd[0]) : [],
        sample_past: past.slice(0, 5).map((e) => ({
          date: e.date,
          title: e.title,
          forecast: e.forecast,
          previous: e.previous,
          actual: e.actual,
        })),
      });
    } catch (err) {
      return json({ ok: false, error: String(err && err.message) }, 502);
    }
  }

  // status: هرگز مقدار متغیرها را برنمی‌گرداند، فقط بودن یا نبودنشان.
  const env_set = {
    ECON_EXPORT_URL: !!env.ECON_EXPORT_URL,
    ECON_EXPLAIN_URL: !!env.ECON_EXPLAIN_URL,
    ECON_MINIAPP_URL: !!env.ECON_MINIAPP_URL,
    ECON_EXPORT_KEY: !!env.ECON_EXPORT_KEY,
    ADMIN_KEY: !!env.ADMIN_KEY,
    CRM_LEAD_INTAKE_URL: !!env.CRM_LEAD_INTAKE_URL,
    CRM_LEAD_INTAKE_KEY: !!env.CRM_LEAD_INTAKE_KEY,
    GEMINI_API_KEY: !!env.GEMINI_API_KEY,
    CONTENT_CHANNEL_ID: !!env.CONTENT_CHANNEL_ID,
    CONTENT_CHANNEL_USERNAME: !!env.CONTENT_CHANNEL_USERNAME,
    GITHUB_DISPATCH_TOKEN: !!env.GITHUB_DISPATCH_TOKEN,
    DB: !!env.DB,
  };

  async function count(sql) {
    try {
      const row = await env.DB.prepare(sql).first();
      return row ? Object.values(row)[0] : null;
    } catch (err) {
      return "no table";
    }
  }

  return json({
    ok: true,
    build: BUILD,
    env_set,
    last_sync: await readSyncState(env),
    mirrored: {
      events: await count("SELECT COUNT(*) FROM econ_events"),
      labels: await count("SELECT COUNT(*) FROM econ_labels"),
      holidays: await count("SELECT COUNT(*) FROM econ_holidays"),
      ai_cache: await count("SELECT COUNT(*) FROM econ_ai_cache"),
      ai_kb: await count("SELECT COUNT(*) FROM ai_kb"),
      // جای‌گزینیِ اکسپرت: تازه‌ها باید ۱۶۴ باشند، قدیمی‌ها صفر، و همه بردار داشته باشند.
      ai_kb_ssprox: await count("SELECT COUNT(*) FROM ai_kb WHERE category = 'SSProX'"),
      ai_kb_old_expert: await count("SELECT COUNT(*) FROM ai_kb WHERE category = 'اکسپرت'"),
      ai_kb_no_vector: await count("SELECT COUNT(*) FROM ai_kb WHERE embedding IS NULL"),
      kb_seed_version: await readConfig(env, "kb_seed_version").catch(() => ""),
      content_files: await count("SELECT COUNT(*) FROM content_library"),
      content_texts: await count("SELECT COUNT(*) FROM text_content"),
      phone_book: await count("SELECT COUNT(*) FROM phone_book"),
      econ_subscribers: await count("SELECT COUNT(*) FROM econ_subscriber WHERE subscribed = 1"),
    },
    lead_outbox_pending: await count("SELECT COUNT(*) FROM lead_outbox"),
    // تا وقتی enabled برابر false است، ارسال با n8n است و ورکر ساکت.
    // این تنها راه دیدنِ آن وضعیت از بیرون است.
    econ_sender: await senderStatus(env),
    // شمارشِ کوئری‌های همین ایزوله و اندازه‌ی کش.
    //
    // چرا اینجاست: سقفِ روزانه‌ی D1 یک بار پر شد و ربات برای یازده هزار
    // نفر ساکت ماند، و تا آن لحظه هیچ عددی نداشتیم که رشدِ مصرف را
    // نشان بدهد - فقط درصدِ روی داشبوردِ کلادفلر، که دیدنش دستی است.
    //
    // این عدد فقط مالِ همین ایزوله است و کلِ حساب را نمی‌گوید؛ ولی
    // نسبتِ hit به miss را می‌گوید، و همان چیزی است که وقتی کشی اضافه
    // می‌کنی باید بتوانی ببینی کار می‌کند یا نه.
    cache: cacheStats(),
  });
}

// هشدار قبل از خبر - و سرِ باز شدنِ هر پنجره، درِینِ موازی‌اش.
//
// ─── چرا درِین اضافه شد ──────────────────────────────────────
//
// هشدار تنها پیامی بود که درِینِ موازی نداشت. اندازه‌گیریِ ۸
// اکتبر: ۳٬۳۸۴ مشترکِ فعال، و هر خبرِ مهم به ۵۴۰ نفر رسیده بود -
// سخنرانی ترامپ، صورت‌جلسه‌ی فدرال‌رزرو، سخنرانی والر، هر سه
// دقیقاً ۵۴۰. آن عدد ۱۲ تیکِ پنج‌دقیقه‌ای × ۴۵ پیام است، یعنی
// سقفِ بودجه و نه چیزِ دیگر.
//
// بدترش ترتیب بود: پنجره‌ی ۶۰ دقیقه زودتر باز می‌شود و بودجه را
// می‌برد، پس ۴۱۵ نفری که «۵ دقیقه قبل» را انتخاب کرده بودند
// عملاً هرگز چیزی نگرفتند - و همین گزارش شد.
//
// دیسپچ فقط سرِ باز شدنِ یک پنجره انجام می‌شود،
// نه هر تیکی که خبری در یک‌ساعتِ پیشِ رو دارد: چهار اجرا به‌جای
// هشتاد، با همان نتیجه.
//
// ─── ترتیب: اول تصمیم و دیسپچ، بعد (فقط اگر لازم شد) جاروی ورکر ───
//
// ۹ اکتبر برای دو خبرِ ۱۴:۰۰ فقط پنجره‌ی ۶۰ دقیقه رفت؛ ۳۰ و ۱۵ و ۵
// اجرا نشد و ~۲٬۸۶۰ نفر هشدار نگرفتند. دلیل: دیسپچ بعد از
// runAlertSweep بود و آن جارو کلِ مشترکین را قدم می‌زند؛ کسانی که
// هشدارشان رفته هم یک claimِ ناموفق می‌خورند، و صدها claim سقفِ
// subrequest را پر می‌کرد، جارو می‌شکست، و دیسپچ هرگز نمی‌رسید.
//
// حالا تصمیم فقط از خواندنِ رویدادهاست و پیش از هر کارِ سنگین
// می‌آید. اگر دیسپچ گرفت، درِین کارِ ارسال را می‌کند و جاروی ورکر
// اصلاً اجرا نمی‌شود (هم subrequest و هم نوشتنِ بی‌خود نمی‌سوزد).
// جارو فقط تورِ ایمنی است: وقتی دیسپچ شکست خورد یا پنجره‌ای باز
// نبود، مثل قبل.
//
// ─── بعد از دیسپچ: جاروی ورکر فقط برای «کم‌اهمیت» ─────────────────
//
// جاروی کاملِ ورکر در هر تیکی که خبرِ مهمی در یک‌ساعتِ پیشِ رو بود،
// همه‌ی مشترکینی را که موعدشان رسیده بود قدم می‌زد - حتی آن‌هایی که
// درِینِ همان پنجره چند دقیقه پیش هشدارشان را داده بود. هر کدام یک
// claimِ ناموفق: تا دو هزار کوئری در یک تیک (پنجره‌ی ۱۵ دقیقه ۱٬۹۸۰
// مشترک دارد)، و CPUِ صدها میلی‌ثانیه. روی پلنِ رایگان (۵۰ کوئری، ~۱۰
// میلی‌ثانیه) چنین تیکی کشته می‌شود.
//
// «مهم» و «خیلی مهم» را درِین می‌فرستد. پس جاروی ورکر حالا فقط «کم‌اهمیت»
// را می‌فرستد (که درِین ندارد و حدودِ ۵۰ نفر روشنش کرده‌اند)، و فقط از
// میانِ همان مشترکین می‌خواند. اگر دیسپچ شکست بخورد، پنجره‌اش در
// econ_alt_retry می‌ماند و تا ۱۵ دقیقه هر تیک دوباره دیسپچ می‌شود؛ و
// همان تیکِ شکست، جاروی کاملِ قبلی تورِ ایمنی است.
const ALT_RETRY_KEY = "econ_alt_retry";
const ALT_RETRY_MS = 15 * 60 * 1000;

async function alertTick(env) {
  let dispatched = false;
  let failed = false;
  try {
    let opening = await alertOpeningNow(env);
    // پنجره‌هایی که دیسپچشان در تیک‌های قبل شکست خورده.
    let retry = null;
    try {
      const raw = await readConfig(env, ALT_RETRY_KEY);
      retry = raw ? JSON.parse(raw) : null;
    } catch {
      retry = null;
    }
    if (retry && Number(retry.until) > Date.now() && Array.isArray(retry.tiers)) {
      opening = [...new Set([...opening, ...retry.tiers])].sort((x, y) => y - x);
    }
    if (opening.length > 0) {
      // ۱۴ اکتبر هر پنجره دوبار دیسپچ شد (با ~۳۰ ثانیه فاصله) و دو
      // دسته کارگر روی هم افتادند. یک قفلِ کوتاه (ردیفِ bot_config،
      // INSERT OR IGNORE) فقط اولی را می‌گذراند؛ اگر دیسپچ شکست
      // بخورد قفل برداشته می‌شود تا تیکِ بعد دوباره امتحان کند.
      const lockKey = "econ_altdisp_" + opening.join("-") + "_" + Math.floor(Date.now() / 240000);
      let mine = true;
      try {
        const ins = await env.DB
          .prepare("INSERT OR IGNORE INTO bot_config (key, value, updated_at) VALUES (?, ?, ?)")
          .bind(lockKey, "1", new Date().toISOString())
          .run();
        mine = (ins.meta ? ins.meta.changes || 0 : 1) > 0;
      } catch (_) {
        mine = true;
      }
      if (!mine) {
        console.log("دیسپچِ تکراریِ هشدار رد شد:", lockKey);
        dispatched = true;
      } else {
        const r = await dispatchWorkflow(env, "econ-alert.yml");
        dispatched = !!(r && r.ok);
        console.log("شروعِ درِینِ هشدار:", JSON.stringify({ opening, ...r }));
        if (dispatched) {
          if (retry) await env.DB.prepare("DELETE FROM bot_config WHERE key = ?").bind(ALT_RETRY_KEY).run().catch(() => {});
        } else {
          failed = true;
          await env.DB.prepare("DELETE FROM bot_config WHERE key = ?").bind(lockKey).run().catch(() => {});
          const until = retry && Number(retry.until) > Date.now() ? Number(retry.until) : Date.now() + ALT_RETRY_MS;
          await writeConfig(env, ALT_RETRY_KEY, JSON.stringify({ tiers: opening, until })).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error("تصمیمِ درِینِ هشدار شکست خورد:", err && err.message);
  }
  // جاروی کامل فقط وقتی دیسپچِ یک پنجره‌ی باز شکست خورد.
  return runAlertSweep(env, new Date(), null, null, false, { lowOnly: !failed });
}

/** آیا این کار در این تیک واقعاً چیزی فرستاد؟ (خطِ ارسالِ کرانِ پنج‌دقیقه‌ای) */
function laneSent(r) {
  if (!r || r.skipped || r.idle) return false;
  // throttled عمداً شمرده نمی‌شود: در خلاصه یعنی «فعلاً کسی نیست، تا
  // بازسازیِ ساعتی صبر کن» - اگر خط را می‌بست، تا ۱۱:۰۰ هیچ کارِ دیگری
  // نوبت نمی‌گرفت.
  const n = (r.sent || 0) + (r.failed || 0) + (r.blocked || 0) + (r.chunk_sent || 0) + (r.chunk_failed || 0);
  return n > 0 || !!r.stopped;
}

async function notifyMorningOwner(env,text) {
  try {
    const response=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify({chat_id:OWNER_ID,text})});
    return (await response.json()).ok===true;
  }catch{return false;}
}
async function maintainMorning(env,now=new Date()) {
  return morningWatchdog(env,now,{prepare:prepareDailyDigest,progress:(e,date)=>batchProgress(e,'digest',date),dispatch:dispatchWorkflow,notify:notifyMorningOwner,dispatchCalendar:true});
}

export default {
  async fetch(request, env, execution) {
    if (!env.BOT_TOKEN) {
      return new Response("BOT_TOKEN تنظیم نشده است (به‌عنوان secret در Cloudflare ست کنید)", {
        status: 500,
      });
    }

    const url = new URL(request.url);

    if (url.pathname === "/team" || url.pathname === "/team/") return teamInbox(request,env);

    if (url.pathname === "/health") {
      return new Response("ok " + BUILD);
    }

    // مسیرهای تشخیص. وقتی چیزی کار نمی‌کند، بدون این‌ها باید بین «کد
    // دیپلوی نشده»، «متغیر ست نشده»، «Cron اجرا نمی‌شود» و «n8n جواب
    // نمی‌دهد» حدس زد. این‌ها همان چهار حالت را از هم جدا می‌کنند.
    if (
      url.pathname === "/admin/business-student-status" ||
      url.pathname === "/admin/business-student-enable" ||
      url.pathname === "/admin/student-archive-status" ||
      url.pathname === "/admin/student-archive-upgrade" ||
      url.pathname === "/admin/student-archive-selftest" ||
      url.pathname === "/admin/student-group-selftest" ||
      url.pathname === "/admin/student-import-status" ||
      url.pathname === "/admin/student-import-selftest" ||
      url.pathname === "/admin/telegram-broadcast-fast-enable" ||
      url.pathname === "/admin/telegram-broadcast" ||
      url.pathname === "/admin/telegram-broadcast-drain" ||
      url.pathname === "/admin/status" ||
      url.pathname === "/admin/sync" ||
      url.pathname === "/admin/ff-probe" ||
      url.pathname === "/admin/econ-morning" ||
      url.pathname === "/admin/econ-maintenance" ||
      url.pathname === "/admin/econ-sender" ||
      url.pathname === "/admin/econ-digest" ||
      url.pathname === "/admin/econ-holiday" ||
      url.pathname === "/admin/econ-dispatch" ||
      url.pathname === "/admin/econ-alerts" ||
      url.pathname === "/admin/econ-alert-drain" ||
      url.pathname === "/admin/d1-plan" ||
      url.pathname === "/admin/day-claim-selftest" ||
      url.pathname === "/admin/cert-next" ||
      url.pathname === "/admin/cert-asset" ||
      url.pathname === "/admin/cert-done" ||
      url.pathname === "/admin/cert-fail" ||
      url.pathname === "/admin/cert-sweep" ||
      url.pathname === "/admin/cert-selftest" ||
      url.pathname === "/admin/ai-ask" ||
      url.pathname === "/admin/env-names" ||
      url.pathname === "/admin/econ-ingest" ||
      url.pathname === "/admin/econ-explain" ||
      url.pathname === "/admin/econ-greet" ||
      url.pathname === "/admin/econ-greet-drain" ||
      url.pathname === "/admin/econ-notice" ||
      url.pathname === "/admin/econ-notice-drain" ||
      url.pathname === "/admin/live-trade-campaign" ||
      url.pathname === "/admin/market-close-notice" ||
      url.pathname === "/admin/membership" ||
      url.pathname === "/admin/notice-preview" ||
      url.pathname === "/admin/dow-notice-20261216" ||
      url.pathname === "/admin/goals-notice-20261223" ||
      url.pathname === "/admin/ssprox-release-start" ||
      url.pathname === "/admin/books-2027" ||
      url.pathname === "/admin/book-preview" ||
      url.pathname === "/admin/ssprox-release-preview" ||
      url.pathname === "/admin/usage" ||
      url.pathname === "/admin/members" ||
      url.pathname === "/admin/support-followup" ||
      url.pathname === "/admin/schema" ||
      url.pathname === "/admin/batch" ||
      url.pathname === "/admin/content" ||
      url.pathname === "/admin/spot-archive" ||
      url.pathname === "/admin/voice-status" ||
      url.pathname === "/admin/expert-video-status" ||
      url.pathname === "/admin/econ-day" ||
      url.pathname === "/admin/crm-import" ||
      url.pathname === "/admin/crm-selftest" ||
      url.pathname === "/admin/crm-leads" ||
      url.pathname === "/admin/crm-lead-delete" ||
      url.pathname === "/admin/crm-backfill" ||
      url.pathname === "/admin/sales-report" ||
      url.pathname === "/admin/webhook"
    ) {
      return handleAdmin(request, url, env);
    }

    // API پنل CRM. اینجاست، نه داخل handleAdmin: آن تابع فقط برای
    // مسیرهای فهرست‌شده‌ی بالا صدا زده می‌شود، پس هرچه داخلش بود از
    // بیرون دیده نمی‌شد - همان تله‌ای که /crm/* را روی پروداکشن ۴۰۴
    // می‌کرد در حالی که کدش دیپلوی شده بود.
    //
    // احراز هویت خودش را دارد (نشستِ crm_session) و به ADMIN_KEY کاری
    // ندارد، پس پیش از دروازه‌ی کلیدِ مدیر می‌آید. اگر مسیر مالِ او
    // نباشد null برمی‌گرداند و کار پایین ادامه پیدا می‌کند.
    const crm = await handleCrmApi(request, url, env);
    if (crm) return crm;

    // صفحه‌ی «هوش مصنوعی» در CRM. روی دامنه‌ی دیگری است، پس مرورگر اول
    // یک درخواست OPTIONS می‌فرستد - و آن درخواست هدر کلید را ندارد،
    // چون مرورگر عمداً نمی‌فرستدش. پس باید پیش از احراز هویت جواب بگیرد،
    // وگرنه هر درخواستی از صفحه پشت یک ۴۰۱ گیر می‌کند که در کنسول حتی
    // معلوم نیست از کجاست.
    if (url.pathname.startsWith("/admin/ai/")) {
      if (request.method === "OPTIONS") return corsPreflight();
      return handleAdmin(request, url, env);
    }

    // آینه‌ی خواندنی CRM. صفحه فقط وقتی سراغش می‌آید که n8n جواب نداده
    // باشد، پس در حالت سالم هیچ باری اینجا نمی‌آید.
    if (url.pathname.startsWith("/crm-mirror/")) {
      if (request.method === "OPTIONS") return mirrorPreflight();
      const auth = request.headers.get("authorization") || "";
      const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : "";
      if (!token || !(await isValidCrmSession(env, token))) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }
      return handleMirrorApi(request, url, env);
    }

    // دفترچه‌ی شماره‌ها. برخلاف /crm-mirror اینجا آینه نیست - منبع
    // اصلی همین D1 است، چون شماره‌ها را خود ربات می‌گیرد.
    if (url.pathname.startsWith("/crm/phones")) {
      if (request.method === "OPTIONS") return phonesPreflight();
      const auth = request.headers.get("authorization") || "";
      let token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : "";
      // دانلود CSV با یک <a download> انجام می‌شود و مرورگر روی آن
      // درخواست هدر نمی‌گذارد؛ برای همین مسیر خروجی توکن را از کوئری هم
      // می‌پذیرد. توکن همان توکن نشست است و عمر کوتاهی دارد.
      if (!token) token = url.searchParams.get("token") || "";
      if (!token || !(await isValidCrmSession(env, token))) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }
      return handlePhonesApi(request, url, env);
    }

    // فرم منتورینگ سایت.
    //
    // پیش از این مستقیم به n8n می‌زد و هر رد شدن یعنی یک مشتریِ
    // از‌دست‌رفته، چون وردپرس تلاش مجدد ندارد. حالا ورکر می‌گیرد، همان
    // لحظه در D1 می‌نویسد، و رساندنش به CRM کار صندوق خروجی است.
    if (url.pathname === "/intake/mentoring") {
      return handleMentoringIntake(request, env);
    }

    // وبهوک پرداخت. جای‌گزینِ POST /payment/verify در n8n - با این تفاوت
    // که این یکی کلید می‌خواهد و آن یکی برای هر کسی روی اینترنت باز بود.
    if (url.pathname === "/intake/payment") {
      return handlePaymentIntake(request, env);
    }

    // مینی‌اپ تقویم. تا پیش از این مستقیم به n8n می‌زد و با هر قطعی آن
    // هاست، همه‌ی تب‌های تقویم خالی می‌شدند در حالی که خود ربات - که از
    // آینه‌ی D1 می‌خواند - سالم بود. حالا هر دو از یک منبع می‌خوانند.
    if (url.pathname === "/econ/miniapp") {
      return handleMiniapp(request, env);
    }

    // خودِ صفحه‌ی مینی‌اپ. پیش از این روی GitHub Pages بود، یعنی آدرسی
    // که کاربر باز می‌کرد به نامِ صاحبِ مخزن گره خورده بود - هر انتقال
    // مالکیت، اپ را برای همه می‌شکست. حالا از همین‌جا می‌آید.
    //
    // عمداً عمومی است: تلگرام وب‌ویو را بدون هیچ هدری باز می‌کند، پس
    // اینجا جای احراز هویت نیست. صفحه هم داده‌ای ندارد؛ داده را
    // /econ/miniapp می‌دهد که initData را بررسی می‌کند.
    if (url.pathname === "/econ/app") {
      return new Response(ECON_APP_HTML, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          // «?v=» با هشِ محتوا عوض می‌شود، پس هر آدرس برای همیشه یک
          // محتوا دارد و می‌شود بلندمدت کشش کرد. immutable مهم است:
          // وب‌ویوی تلگرام سرسختانه کش می‌کند و بدون آن هر بار همان
          // صفحه دوباره از ورکر خوانده می‌شود.
          "Cache-Control": "public, max-age=31536000, immutable",
          // صفحه فقط باید داخل وب‌ویوی تلگرام باز شود.
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        },
      });
    }

    // مسیر webhook شامل خود توکن است تا کسی نتواند بدون دانستن توکن
    // درخواست جعلی به این آدرس بفرستد.
    // ورودیِ فید تقویم از جاب GitHub Actions.
    //
    // بیرون از /admin است چون فرستنده‌اش ADMIN_KEY را ندارد و نباید
    // داشته باشد: این مسیر فقط یک کار می‌کند و کلید خودش را دارد.
    if (url.pathname === "/econ/ingest" && request.method === "POST") {
      const { status, body } = await handleIngestPost(request, env);
      return json(body, status);
    }

    // عددهای واقعی از خواننده‌ی مرورگری. مسیر جداست چون کار جداست: این
    // یکی فقط ستون actual را روی ردیف‌های موجود می‌نویسد و هرگز رویداد
    // تازه‌ای نمی‌سازد.
    if (url.pathname === "/econ/actuals" && request.method === "POST") {
      const { status, body } = await handleActualsPost(request, env);
      return json(body, status);
    }

    // دو در برای یک اتاق.
    //
    // مسیر ثابت، راه تازه است: توکن دیگر در آدرس نیست و به‌جایش تلگرام
    // یک هدر مخفی می‌فرستد که با WEBHOOK_SECRET سنجیده می‌شود. فایده‌اش
    // این است که عوض کردن توکن دیگر آدرس را عوض نمی‌کند - پیش از این،
    // هر تعویض توکن یعنی ثبت دوباره‌ی وبهوک، و اگر کسی آن مرحله را جا
    // می‌انداخت ربات بی‌صدا ساکت می‌شد.
    //
    // مسیر قدیمیِ توکن‌دار عمداً باز مانده تا تا وقتی وبهوک روی آدرس
    // تازه ثبت نشده، ربات از کار نیفتد. بعد از سوییچ می‌شود برداشتش.
    if (url.pathname === WEBHOOK_PATH) {
      const given = request.headers.get("x-telegram-bot-api-secret-token") || "";
      // بسته‌شکست: اگر رازی تنظیم نشده، این در اصلاً باز نمی‌شود. یک
      // مسیر ثابتِ بی‌محافظ یعنی هر کسی می‌تواند آپدیت جعلی بفرستد.
      if (!env.WEBHOOK_SECRET || given !== env.WEBHOOK_SECRET) {
        return new Response("unauthorized", { status: 401 });
      }
      return handleTelegramUpdate(request, env, execution);
    }

    if (url.pathname === `/webhook/${env.BOT_TOKEN}`) {
      return handleTelegramUpdate(request, env, execution);
    }

    return new Response("not found", { status: 404 });
  },

  // زمان‌بند آینه‌ی تقویم. اگر n8n قطع باشد این اجرا شکست می‌خورد و
  // آینه‌ی قبلی دست‌نخورده می‌ماند، پس تقویم همچنان جواب می‌دهد - فقط با
  // داده‌ی اجرای موفق قبلی. خطا را بالا نمی‌دهیم تا یک قطعی موقت n8n به
  // خطای مکرر در لاگ ورکر تبدیل نشود؛ ثبتش برای تشخیص کافی است.
  async scheduled(event, env, ctx) {
    // سه کران وجود دارد و هرکدام کار خودش را می‌کند. تفکیک با
    // `event.cron` انجام می‌شود، نه با ساعتِ لحظه‌ی اجرا: کلادفلر برای هر
    // الگو یک رویداد جدا می‌فرستد، و خواندنِ الگو تنها راهی است که با
    // همپوشانیِ زمانی (مثلاً دقیقه‌ی صفر که هم `*/5` و هم `*/10` را
    // برمی‌انگیزد) اشتباه نمی‌شود.
    const cron = event && event.cron ? event.cron : "";

    // The daily report runs separately from economic deliveries. The support
    // sweep can recover a missed trigger or rejected send for each recipient.
    if(cron===MANAGER_REPORT_CRON || cron===FOLLOWUP_CRON){
      ctx.waitUntil(sendManagerReports(env,event.scheduledTime||Date.now())
        .catch(()=>console.error('Private support report failed')));
      if(cron===MANAGER_REPORT_CRON)return;
    }

    // The existing ten-minute tick covers 11:30 UTC. The separate support
    // tick is a fallback and shares the same per-day claim, away from news.
    if(cron==='*/10 * * * *'||cron===FOLLOWUP_CRON){
      ctx.waitUntil(runBookReturn(env,event.scheduledTime||Date.now())
        .catch(()=>console.error("Second book invitation check failed")));
      ctx.waitUntil(sendQualityReport(env,event.scheduledTime||Date.now())
        .catch(()=>console.error('Support quality report failed')));
    }

    // Separate execution keeps private support notices out of the news send budget.
    if (cron===FOLLOWUP_CRON) {
      ctx.waitUntil(sendCampaignReminders(env,event.scheduledTime||Date.now())
        .catch(()=>console.error("Reading follow-up failed")));
      ctx.waitUntil(sendBookReminders(env,event.scheduledTime||Date.now())
        .catch(()=>console.error("Private reading reminder failed")));
      ctx.waitUntil(sendQuestionReport(env).catch(()=>console.error('Question report delivery failed')));
      ctx.waitUntil((async()=>{
        const completed=await drainAnsweredSupportCards(env);
        if(completed.attempted)return;
        await drainSupportNotices(env);
      })().catch(()=>console.error('Support follow-up sweep failed')));
      return;
    }

    // خلاصه‌ی ۷:۳۰ صبح تهران. کران کلادفلر همیشه UTC است، پس ۴:۰۰ UTC
    // دقیقاً ۷:۳۰ تهران است - و چون ایران تغییر ساعت تابستانی ندارد،
    // این تساوی تمام سال برقرار می‌ماند.
    if(cron===DIGEST_CRON) {
      ctx.waitUntil(maintainMorning(env).catch(err=>console.error('Morning maintenance failed:',err?.message)));
      return;
    }

    // گزارش روزانه‌ی فروش - جای‌گزینِ WF-18 که ساعت ۲۱ در n8n اجرا می‌شد.
    if (cron === SALES_REPORT_CRON) {
      ctx.waitUntil(
        sendDailyReport(env)
          .then((n) => console.log("گزارش روزانه‌ی فروش:", JSON.stringify(n)))
          .catch((err) => console.error("گزارش روزانه‌ی فروش شکست خورد:", err && err.message))
      );
      return;
    }

    // هشدار قبل از خبر و اعلام نتیجه. هر پنج دقیقه: کوتاه‌ترین فاصله‌ای
    // که کاربر می‌تواند انتخاب کند پنج دقیقه است، و دفترِ ارسال جلوی
    // تکرار را می‌گیرد، پس فاصله‌ی کوتاه‌تر فقط بارِ بی‌مورد است.
    if (cron === INGEST_CRON) {
      if(new Date(event.scheduledTime||Date.now()).getUTCHours()===2)ctx.waitUntil(pruneSentLog(env).catch(err=>console.error("Sent log cleanup failed:",err?.message)));
      // تقویم را خودمان شروع می‌کنیم، نه زمان‌بندِ گیت‌هاب.
      //
      // ff-calendar.yml کرانِ ساعتیِ خودش را دارد، ولی زمان‌بندِ گیت‌هاب
      // «بهترین تلاش» است و اندازه‌گیری شد: در ۳۹ ساعت فقط ۱۰ اجرا،
      // یعنی هر سه تا پنج ساعت یک بار به‌جای هر ساعت.
      //
      // این برای خبرهای برنامه‌ریزی‌شده فرقی نمی‌کند - فید کلِ هفته را
      // دارد - ولی برای چیزهایی که دیر به تقویم اضافه می‌شوند فرق
      // می‌کند، و سخنرانی‌ها دقیقاً همان‌ها هستند. نمونه‌ی واقعی:
      // سخنرانیِ ترامپِ ۲۲ سپتامبر ساعت ۰۴:۰۰ UTC در جدول نبود و
      // خلاصه‌ی صبح نوشت «رویداد مهمی ثبت نشده»؛ همان روز ساعت ۲۲ در
      // جدول بود.
      //
      // کرانِ کلادفلر سرِ وقت است، پس صدا زدن از اینجا همان ساعتی بودنی
      // را که از اول طراحی شده بود واقعاً اجرا می‌کند. دقیقه‌ی ۱۷ یعنی
      // آخرین جمع‌آوری پیش از خلاصه ۰۳:۱۷ است - چهل و سه دقیقه فاصله،
      // که هم تازه است هم وقت دارد تمام شود.
      //
      // زمان‌بندِ خودِ گیت‌هاب سرِ جایش می‌ماند: دو اجرای هم‌زمان ضرری
      // ندارد چون نوشتن upsert است، و concurrency در خودِ ورک‌فلو
      // هم‌پوشانی را می‌گیرد.
      ctx.waitUntil(
        dispatchWorkflow(env, "ff-calendar.yml")
          .then((r) => console.log("شروعِ جمع‌آوریِ تقویم:", JSON.stringify(r)))
          .catch((err) => console.error("شروعِ جمع‌آوریِ تقویم شکست خورد:", err && err.message))
      );
      // تعطیلات از خودِ ورکر می‌آید - آن سرویس درخواستِ Workers را رد
      // نمی‌کند. فقط رویدادها باید از راهِ گیت‌هاب بیایند.
      ctx.waitUntil(
        ingestHolidays(env)
          .then((n) => {
            if (n && !n.skipped) console.log("تعطیلات تقویم:", JSON.stringify(n));
          })
          .catch((err) => console.error("تعطیلات تقویم شکست خورد:", err && err.message))
      );
      return;
    }

    if (cron === ALERT_CRON) {

      // خواندنِ عددهای واقعی، سرِ وقت.
      //
      // این کار زمان‌بندیِ خودش را در گیت‌هاب دارد، ولی زمان‌بندِ گیت‌هاب
      // «بهترین تلاش» است و در عمل حدود ۸۲٪ اجراها را نمی‌رساند؛ نتیجه‌اش
      // ستونِ «واقعی» بود که دو تا سه ساعت بعد از انتشار پر می‌شد.
      // کرانِ کلادفلر سرِ وقت است، پس صدا زدن از اینجا همان زمان‌بندیِ
      // طراحی‌شده را واقعاً اجرا می‌کند.
      //
      // scheduledTime و نه Date.now(): همان لحظه‌ای که کران برایش
      // برنامه‌ریزی شده. چند ثانیه تأخیر در اجرا نباید دقیقه را جابه‌جا
      // کند و تیک را بیندازد.
      if (isActualsSlot(new Date(event.scheduledTime || Date.now()))) {
        ctx.waitUntil(
          dispatchWorkflow(env, "ff-actuals.yml")
            .then((r) => console.log("شروعِ خواندنِ عددها:", JSON.stringify(r)))
            .catch((err) => console.error("شروعِ خواندنِ عددها شکست خورد:", err && err.message))
        );
      }

      // دورِ دومِ خلاصه‌ی صبح، ۹:۰۰ تهران. توضیح در digestRetry.js.
      if (isDigestRetrySlot(new Date(event.scheduledTime || Date.now()))) {
        ctx.waitUntil(
          dispatchWorkflow(env, "econ-digest.yml", {date:businessDate()})
            .then((r) => console.log("دورِ دومِ خلاصه:", JSON.stringify(r)))
            .catch((err) => console.error("دورِ دومِ خلاصه شکست خورد:", err && err.message))
        );
      }

      // ─── خطِ ارسال: یکی‌یکی، نه همه با هم ─────────────────────────
      //
      // تا ۱۱ نوامبر هر کدام از این‌ها یک waitUntilِ موازی بود. همه در یک
      // اجرای ورکر شریک‌اند - یک سقفِ ۵۰ درخواستِ بیرونی، ۵۰ کوئری و CPUِ
      // پلنِ رایگان - و هر کدام بودجه‌ی ۴۵ پیامیِ خودش را داشت. روزی که دو
      // تا هم‌زمان کار داشتند (مثلاً خلاصه و هشدار)، جمعشان از سقف رد
      // می‌شد و هر دو وسطِ کار می‌ایستادند.
      //
      // حالا به ترتیبِ فوریت می‌روند و اولین کاری که واقعاً چیزی فرستاد،
      // بقیه را به تیکِ بعد می‌سپارد. هیچ‌کدام کارِ اصلیِ ارسال نیست - آن
      // را ورک‌فلوهای گیت‌هاب با درخواست‌های جدا انجام می‌دهند - این‌ها
      // تورِ ایمنی‌اند و یک تیک تأخیر برایشان بی‌اهمیت است.
      //
      // هشدار اول است چون تنها پیامی است که دیر رسیدنش یعنی بی‌فایده.
      // چرایِ شکلِ خودِ هشدار بالای alertTick نوشته شده.
      const lane = [
        ["نگهبان خلاصه",()=>maintainMorning(env)],
        ["هشدار قبل از خبر", () => alertTick(env)],
        ["اطلاعیه", () => drainNotice(env)],
        ["ادامه‌ی خلاصه", () => drainDailyDigest(env)],
        ["اعلان تعطیلی", () => drainHolidayNotice(env)],
        ["سلام دوشنبه", () => drainWeeklyGreeting(env)],
        [
          "صف پیام همگانی",
          () => ensureCrmSchema(env).then(() => drainPendingBroadcasts(env, telegramSender(env))),
        ],
        ["اعلام نتیجه", () => runResultSweep(env)],
        ["همگانی تلگرام", async () => {
          if(!(await broadcastPending(env))) return {idle:true};
          await dispatchWorkflow(env,"telegram-broadcast-fast.yml");
          const r=await drainBroadcast(env);
          return {chunk_sent:r.processed||0,stopped:!!r.paused,retry_after:r.retry_after};
        }],

      ];
      ctx.waitUntil(
        (async () => {
          for (const [name, run] of lane) {
            let r = null;
            try {
              r = await run();
            } catch (err) {
              console.error(name + " شکست خورد:", err && err.message);
              continue;
            }
            if (laneSent(r)) {
              console.log(name + ":", JSON.stringify(r));
              break;
            }
          }
        })()
      );

      // پایگاه دانش دستیار: اگر seed عوض شده (مثلاً نسخه‌ی تازه‌ی SSProX)
      // خودش همگام و بردارها را می‌سازد. روزِ عادی یک خواندنِ یک‌ردیفی.
      ctx.waitUntil(
        autoSyncIfSeedChanged(env)
          .then((r) => {
            if (r && r.synced) console.log("همگام‌سازیِ خودکارِ پایگاه دانش:", JSON.stringify(r));
          })
          .catch((err) => console.error("همگام‌سازیِ خودکارِ پایگاه دانش شکست خورد:", err && err.message))
      );

      // گواهی‌های گیرکرده. فقط وقتی درخواستی در جریان است چیزی می‌خواند: در
      // روزِ عادی یک خواندنِ یک‌ردیفی از bot_config است و بس.
      ctx.waitUntil(
        certSweepIfPending(env)
          .then((r) => {
            if (r && r.failed) console.log("گواهیِ گیرکرده:", JSON.stringify(r));
          })
          .catch((err) => console.error("جاروی گواهی شکست خورد:", err && err.message))
      );

      // و ورک‌فلوی موازیِ سلام را هم خودمان صدا می‌زنیم.
      //
      // ─── چرا این اضافه شد ────────────────────────────────────────
      //
      // econ-greet.yml کرانِ خودش را دارد - دوشنبه ۰۵:۰۰ UTC - ولی
      // زمان‌بندِ گیت‌هاب «بهترین تلاش» است و هر هفته ساعت‌ها دیر کرد:
      // ۵ اکتبر ۱۲:۰۷، ۲۸ سپتامبر ۱۱:۳۲، ۲۱ سپتامبر ۱۰:۲۹. پنجره‌ی
      // سلام ۱۱:۰۰ تهران (۰۷:۳۰ UTC) بسته می‌شود، پس ورک‌فلو هر هفته
      // چهار-پنج ساعت بعد از بسته شدنِ پنجره می‌رسید و هیچ کاری
      // نمی‌کرد.
      //
      // نتیجه‌اش در دفترِ ارسال دیده می‌شود: ۲٬۷۰۰ سلام در دو دوشنبه،
      // یعنی حدودِ ۱٬۳۵۰ نفر از پانزده هزار - دقیقاً همان چیزی که
      // کرانِ خودِ ورکر به‌تنهایی می‌تواند بفرستد (سی تیک × ۴۵).
      //
      // ۹:۰۰ تهران و نه ۸:۳۰: پیش از ۹، سلام منتظرِ تمام شدنِ خلاصه
      // می‌ماند و دورهای ورک‌فلو بی‌فایده می‌سوزند.
      ctx.waitUntil(
        (async () => {
          const hhmm = tehranHhmm(new Date(event.scheduledTime || Date.now()));
          if (tehranWeekday(new Date()) !== "Mon") return;
          if (hhmm < "09:00" || hhmm >= "09:05") return;
          const r = await dispatchWorkflow(env, "econ-greet.yml");
          console.log("شروعِ درِینِ سلام:", JSON.stringify(r));
        })().catch((err) =>
          console.error("شروعِ درِینِ سلام شکست خورد:", err && err.message)
        )
      );
      return;
    }

    // همگام‌سازی تقویم از n8n برداشته شد.
    //
    // جمع‌آوری مستقیم (econ_worker_ingest) روشن است و همان جدول را پر
    // می‌کند، پس این کشیدن نه‌تنها لازم نیست، بلکه می‌تواند داده‌ی تازه‌تر
    // را با نسخه‌ی کهنه‌ی n8n بازنویسی کند. تابعش می‌ماند و از
    // /admin/sync دستی قابل اجراست.

    // جدول‌ها، فقط اگر کدِ تازه طرحِ تازه‌ای آورده باشد (schemaGate.js).
    // روزِ عادی یک خواندنِ یک‌ردیفی برای هر ایزوله است.
    ctx.waitUntil(
      ensureAllSchemas(env)
        .then((r) => {
          if (r && r.built) console.log("طرحِ جدول‌ها ساخته شد:", JSON.stringify(r));
        })
        .catch((err) => console.error("ساختِ طرحِ جدول‌ها شکست خورد:", err && err.message))
    );

    // تلاش دوباره برای لیدهایی که موقع ثبت نتوانستند به CRM برسند. این
    // چیزی است که قطعی n8n را از «مشتری از دست رفت» به «مشتری چند دقیقه
    // دیرتر در CRM ظاهر شد» تبدیل می‌کند.
    ctx.waitUntil(
      drainLeadOutbox(env)
        .then((n) => {
          if (n && !n.skipped && (n.sent || n.failed)) {
            console.log("ارسال لیدهای معلق:", JSON.stringify(n));
          }
        })
        .catch((err) => console.error("ارسال لیدهای معلق شکست خورد:", err && err.message))
    );

    // آینه‌ی CRM هم برداشته شد: پنل حالا مستقیم از جدول‌های crm_ در D1
    // می‌خواند، پس آینه‌ای که از n8n پر می‌شد دیگر هیچ‌کس را نجات نمی‌دهد.

    // پاک‌سازی یک‌باره؛ بعد از اولین اجرا فقط یک خواندن از bot_config
    // است و برمی‌گردد.
    ctx.waitUntil(
      stripInstagramHandleOnce(env)
        .then((n) => {
          if (n && n.changed) console.log("آیدی اینستاگرام از متن لایو ترید برداشته شد.");
        })
        .catch((err) => console.error("پاک‌سازی متن لایو ترید شکست خورد:", err && err.message))
    );

    ctx.waitUntil(
      setIntroP04CaptionOnce(env)
        .then((n) => {
          if (n && n.changed) console.log("کپشن قسمت ۴ دوره‌ی مقدماتی نوشته شد.");
        })
        .catch((err) => console.error("کپشن قسمت ۴ نوشته نشد:", err && err.message))
    );
  },
};
