import {
  RLM,
  IMPORTANCE_EMOJI,
  DAY_FA,
  etTimeToTehran,
  etMinutesUntilNow,
  formatJalaliDate,
  formatCountdown,
  statusBadge,
  relativeTimeFa,
  toPersianDigits,
} from "./format.js";
import { businessDate } from "./dayClock.js";
import { holidayLabel } from "./holidayNames.js";
import { currencyLabel, currencyFlag } from "./currencies.js";
import { makeLabelHelpers, mdCell, wrapName } from "./labels.js";
import { ALERT_LEVELS, DEFAULT_LEVELS } from "./levels.js";

// همان فیلتر و مرتب‌سازی که هر دو نمای متن و markdown از آن استفاده
// می‌کنند، تا دو نسخه هرگز از هم جدا نیفتند.
function todaysEvents(events, now = new Date()) {
  const today = businessDate(now);
  return events
    .filter((e) => e.date === today && e.importance !== "low")
    .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
}

// سقفِ تعدادِ رویدادها در هر نما.
//
// با نُه ارز، یک روزِ شلوغ می‌تواند هشتاد رویداد داشته باشد و هفته
// چندصد. جدولی به آن اندازه خوانده نمی‌شود - و پیامِ تلگرام هم سقفِ
// چهار هزار کاراکتری دارد که با آن حجم رد می‌شود و کاربر هیچ نمی‌بیند.
//
// وقتی سقف می‌خورد، کم‌اهمیت‌ها اول کنار می‌روند: ترتیب بر اساس اهمیت
// است، نه بریدنِ کورِ ته فهرست.
const TODAY_CAP = 25;
const WEEK_CAP = 60;

// سقفِ کاراکتری، که سختگیرانه‌تر از سقفِ تعداد است.
//
// شمردنِ رویدادها کافی نبود: ردیفِ تاشو حدود دو برابرِ ردیفِ جدولِ قبلی
// جا می‌گیرد، پس همان ۶۰ رویدادی که در جدول ۳٫۵ کیلوبایت می‌شد، حالا
// ۹ کیلوبایت است - و تلگرام پیامِ بلندتر از ۴۰۹۶ کاراکتر را رد می‌کند.
// نتیجه‌اش این بود که در شلوغ‌ترین هفته‌ها کاربر هیچ نمی‌دید.
//
// ۳۶۰۰ نه ۴۰۹۶: سرتیترها، نوارِ تعطیلی، شمارشِ معکوس و پانوشت هم بعد از
// ردیف‌ها اضافه می‌شوند و باید جا داشته باشند.
const TEXT_BUDGET = 3600;

const IMPORTANCE_RANK = { high: 0, medium: 1, low: 2 };

/** کم‌اهمیت‌ها اول کنار می‌روند، بعد ترتیبِ زمانی برمی‌گردد. */
function byImportanceThenTime(list) {
  return [...list].sort((a, b) => {
    const ra = IMPORTANCE_RANK[a.importance] ?? 2;
    const rb = IMPORTANCE_RANK[b.importance] ?? 2;
    if (ra !== rb) return ra - rb;
    return (a.date + (a.time || "99:99")).localeCompare(b.date + (b.time || "99:99"));
  });
}

function byTime(list) {
  return [...list].sort((a, b) =>
    (a.date + (a.time || "99:99")).localeCompare(b.date + (b.time || "99:99"))
  );
}

/** اگر از سقف بیشتر بود، کم‌اهمیت‌ها را می‌اندازد و ترتیبِ زمانی را برمی‌گرداند. */
function capByImportance(list, cap) {
  if (!list || list.length <= cap) return list || [];
  return byTime(byImportanceThenTime(list).slice(0, cap));
}

/**
 * همان کارِ capByImportance، ولی سقف بر حسبِ کاراکترِ واقعیِ ردیف است نه
 * تعداد.
 *
 * چرا اندازه‌گیری و نه یک عددِ ثابتِ کوچک‌تر: طولِ ردیف به داده بستگی
 * دارد - نامِ رویداد، بودن یا نبودنِ عددِ واقعی، پرچمِ ارز. عددِ ثابت یا
 * محتاطانه است و بی‌دلیل خبر می‌اندازد، یا خوش‌بینانه است و همان روزی
 * که نباید، پیام را از سقف رد می‌کند.
 *
 * @param {Array} list رویدادها
 * @param {(e:object)=>string} renderRow همان تابعی که ردیف را می‌سازد
 * @param {number} budget کاراکترِ در دسترس
 */
function fitByBudget(list, renderRow, budget) {
  const ranked = byImportanceThenTime(list || []);
  const kept = [];
  let used = 0;
  for (const e of ranked) {
    const size = renderRow(e).length;
    if (used + size > budget) break;
    used += size;
    kept.push(e);
  }
  return byTime(kept);
}

/** آیا این فهرست بیش از یک ارزِ واقعی دارد؟ */
function multiOf(list) {
  return (
    new Set((list || []).map((e) => String(e.currency || "USD")).filter((c) => c !== "All")).size > 1
  );
}

function weekEventsOf(events) {
  const today = businessDate();
  const todayD = new Date(today + "T00:00:00Z");
  const weekEnd = new Date(todayD.getTime() + 7 * 86400000);
  return events
    .filter((e) => {
      if (!e.date || e.importance === "low") return false;
      const d = new Date(e.date + "T00:00:00Z");
      return d >= todayD && d <= weekEnd;
    })
    .sort((a, b) => (a.date + (a.time || "99:99")).localeCompare(b.date + (b.time || "99:99")));
}

// متن‌های زیر عیناً همان چیزی را می‌سازند که نودهای Build Today Text،
// Build Week Text و Build Next Event Text در n8n می‌ساختند - فقط منبع
// داده از جدول‌های n8n به آینه‌ی D1 عوض شده. فرمت پیام دست‌نخورده است تا
// کاربر تفاوتی حس نکند.

// دو نمای امروز و هفته در نسخه‌ی n8n با متد sendRichMessage و ستون
// markdown فرستاده می‌شدند، نه با متن ساده. پس هر دو ساخته می‌شوند: متن
// ساده برای مسیرهایی که همان را می‌خواهند، و markdown برای همان چیزی که
// کاربر واقعاً می‌دید.

export function buildTodayText(events, now = new Date()) {
  const nowIso = now.toISOString();
  const today = businessDate(now);

  const todays = capByImportance(todaysEvents(events, now), TODAY_CAP);

  let text = RLM + "🇺🇸 اخبار مهم اقتصادی امروز (دلار)\n" + RLM + "📅 " + formatJalaliDate(today) + "\n\n";

  if (todays.length === 0) {
    text += RLM + "امروز رویداد مهم اقتصادی ثبت‌شده‌ای برای دلار در منبع فعلی وجود ندارد.\n\n";
  } else {
    for (const e of todays) {
      const emoji = IMPORTANCE_EMOJI[e.importance] || "⚪";
      const timeTehran = e.time ? etTimeToTehran(e.date, e.time) : "";
      text += RLM + emoji + " " + e.event_fa + statusBadge(e.status) + "\n";
      if (timeTehran) text += RLM + "⏰ " + timeTehran + " (به وقت تهران)\n";
      const countdown = e.time ? formatCountdown(etMinutesUntilNow(e.date, e.time)) : "";
      if (countdown) text += RLM + countdown + "\n";
      if (e.forecast || e.previous || e.actual) {
        text += RLM + "پیش‌بینی: " + (e.forecast || "-") + "\n";
        text += RLM + "قبلی: " + (e.previous || "-") + "\n";
        text += RLM + "واقعی: " + (e.actual || (e.status === "upcoming" ? "منتشر نشده" : "-")) + "\n";
      }
      text += RLM + "منبع: " + e.source + "\n\n";
    }
  }

  const lastUpdated = todays.length > 0 ? todays[0].last_updated : nowIso;
  text += RLM + "ℹ️ آخرین بروزرسانی: " + relativeTimeFa(lastUpdated);
  return text;
}

export function buildWeekText(events) {
  const weekEvents = weekEventsOf(events);

  let text = RLM + "📆 تقویم اقتصادی این هفته (دلار)\n\n";

  if (weekEvents.length === 0) {
    text += RLM + "رویداد مهم ثبت‌شده‌ای برای این هفته در منبع فعلی وجود ندارد.";
    return text;
  }

  let lastDate = "";
  for (const e of weekEvents) {
    if (e.date !== lastDate) {
      if (lastDate !== "") text += "\n";
      const d = new Date(e.date + "T00:00:00Z");
      text += RLM + "📅 " + DAY_FA[d.getUTCDay()] + " " + formatJalaliDate(e.date) + "\n\n";
      lastDate = e.date;
    }
    const emoji = IMPORTANCE_EMOJI[e.importance] || "⚪";
    const timeTehran = e.time ? etTimeToTehran(e.date, e.time) : "";
    text += RLM + emoji + " " + e.event_fa + statusBadge(e.status) + "\n";
    if (timeTehran) text += RLM + "⏰ " + timeTehran + " (به وقت تهران)\n";
    if (e.forecast || e.previous || e.actual) {
      text += RLM + "پیش‌بینی: " + (e.forecast || "-") + "\n";
      text += RLM + "قبلی: " + (e.previous || "-") + "\n";
      text += RLM + "واقعی: " + (e.actual || (e.status === "upcoming" ? "منتشر نشده" : "-")) + "\n";
    }
    text += RLM + "منبع: " + e.source + "\n\n";
  }
  text += RLM + "⏰ زمان‌ها به وقت تهران هستن.";
  return text;
}

export function buildNextEventText(events) {
  const today = businessDate();

  // این نما فقط high/medium را نشان می‌دهد و برخلاف دو نمای دیگر، برای
  // low هیچ ایموجی پیش‌فرضی ندارد - این تفاوت در نسخه‌ی n8n هم بود.
  const NEXT_EMOJI = { high: "🔴", medium: "🟡" };

  const upcoming = events
    .filter((e) => e.date && e.importance !== "low" && e.status !== "released" && e.date >= today)
    .sort((a, b) =>
      (a.date + "_" + (a.time || "99:99")).localeCompare(b.date + "_" + (b.time || "99:99"))
    );

  let text = RLM + "⏭ رویداد بعدی اقتصادی دلار\n\n";

  if (upcoming.length === 0) {
    text += RLM + "در حال حاضر رویداد مهم آتی برای دلار در منبع فعلی ثبت نشده است.";
    return text;
  }

  const e = upcoming[0];
  const emoji = NEXT_EMOJI[e.importance] || "⚪";
  const timeTehran = e.time ? etTimeToTehran(e.date, e.time) : "";
  text += RLM + emoji + " " + e.event_fa + "\n";
  text += RLM + "📅 " + formatJalaliDate(e.date) + "\n";
  if (timeTehran) text += RLM + "⏰ " + timeTehran + " (به وقت تهران)\n";
  const countdown = e.time ? formatCountdown(etMinutesUntilNow(e.date, e.time)) : "";
  if (countdown) text += RLM + countdown + "\n";
  if (e.forecast || e.previous) {
    text += "\n" + RLM + "پیش‌بینی: " + (e.forecast || "-") + "\n";
    text += RLM + "قبلی: " + (e.previous || "-") + "\n";
  }
  if (upcoming.length > 1) {
    text += "\n" + RLM + "➕ " + toPersianDigits(upcoming.length - 1) + " رویداد دیگر در صف انتظار است.";
  }
  return text;
}

export function buildAlertSettingsText(sub) {
  const subscribed = sub.subscribed === true;
  const minutes = sub.alert_minutes || 15;
  const on = new Set(
    Array.isArray(sub.alert_levels) && sub.alert_levels.length
      ? sub.alert_levels
      : DEFAULT_LEVELS
  );

  // خلاصه‌ی صبح از فهرست بالا برداشته شد چون دیگر به این کلید وابسته
  // نیست: برای همه‌ی اعضا می‌رود و خط جداگانه‌ی خودش را دارد. ماندنش در
  // فهرستِ «با فعال کردن هشدار...» یعنی کسی که هشدار را خاموش می‌کند
  // فکر کند خلاصه هم قطع شده، در حالی که فردا صبح باز می‌آید.
  return (
    "🔔 هشدار اخبار اقتصادی\n\n" +
    // پیامِ «عدد منتشر شد» برداشته شد - سه شاخصی که با هم منتشر می‌شوند سه
    // پیامِ پشتِ سرِ هم می‌ساختند. این متن هم باید با آن بخواند، وگرنه
    // کاربر منتظرِ پیامی می‌ماند که دیگر نمی‌آید.
    "با فعال کردن هشدار، چند دقیقه قبل از هر خبر مهم بهت یادآوری می‌شه.\n\n" +
    "📊 عدد واقعی بعد از انتشار در همین اپ می‌آید — روی خبر بزن تا ببینی‌اش.\n\n" +
    "خودت انتخاب می‌کنی کدام سطح‌ها برات بیاد — و چند دقیقه قبل.\n\n" +
    "وضعیت فعلی:\n" +
    (subscribed ? "✅" : "❌") + " هشدار روشن است\n" +
    // سه سطح، هرکدام یک خط. پیش از این دو خط بود و هیچ‌کدام «کم‌اهمیت»
    // را نمی‌گفت، چون آن سطح با هیچ حالتی نمی‌رفت.
    ALERT_LEVELS.map(
      (lv) => (on.has(lv.key) ? "✅" : "❌") + " " + lv.emoji + " " + lv.fa + " (" + lv.color + ")"
    ).join("\n") + "\n" +
    "⏱ زمان‌بندی: " + minutes + " دقیقه قبل از انتشار\n" +
    (sub.digest_off ? "❌" : "✅") + " 📰 خلاصه‌ی اخبار، هر روز صبح"
  );
}

// ---------------------------------------------------------------------
// نماهای Rich. نسخه‌ی n8n این‌ها را با متد sendRichMessage می‌فرستاد؛
// جدول markdown، بلوک‌های <details> تاشو و «خوانش برای دلار» همان چیزی
// است که کاربر روی دکمه‌های «امروز» و «این هفته» می‌دید.
// ---------------------------------------------------------------------

/**
 * تعطیلیِ یک روزِ مشخص، از فهرستِ تعطیلات.
 *
 * فهرست همیشه پاس داده نمی‌شود - صداکننده‌های قدیمی دو آرگومان می‌دادند -
 * پس نبودنش خطا نیست و فقط یعنی «نشانی نگذار».
 */
function holidayOn(holidays, date) {
  return (holidays || []).find((h) => h && h.date === date) || null;
}

/**
 * نوارِ بالای نمای امروز.
 *
 * چرا بالای جدول و نه پایینش: کاربر جدول را می‌بیند و بلافاصله قضاوت
 * می‌کند «امروز خبری نیست». اگر دلیلش پایین‌تر نوشته شده باشد، دیگر
 * خوانده نمی‌شود.
 */
function holidayBanner(holiday) {
  if (!holiday) return "";
  // سرتیتر و نه یک خطِ پررنگ: نما با «## اخبار امروز» شروع می‌شود و یک
  // خطِ معمولی زیر آن گم می‌شد. سرتیتر همان وزنِ بصری را دارد که خبر
  // لازم دارد، و 🔴 از دور می‌گوید این یک اعلانِ مهم است نه یک ردیفِ
  // دیگرِ جدول.
  // 🔴 همان نشانی است که در جدول برای خبرهای خیلی مهم به کار می‌رود، پس
  // کاربر معنی‌اش را از قبل می‌داند و اینجا هم بدونِ توضیح می‌فهمد که این
  // خط مهم است.
  //
  // RLM پیش از هر خط: تلگرام جهتِ خط را از اولین حرفِ قوی می‌گیرد و
  // ایموجی حرفِ قوی نیست؛ خطی که با ایموجی و بعد پرانتزِ لاتین شروع
  // می‌شود می‌تواند چپ‌چین بیفتد.
  return (
    "### " + RLM + "🔴 امروز تعطیلی بانکی آمریکا\n\n" +
    RLM + "🏦 **" + mdCell(holidayLabel(holiday)) + "**\n\n" +
    RLM + "📉 نقدینگی بازار پایین است\n\n" +
    RLM + "📰 داده‌ی اقتصادی مهمی منتشر نمی‌شود\n\n" +
    "---\n\n"
  );
}

/**
 * یک رویداد، به‌شکل یک ردیفِ تاشو.
 *
 * ─── چرا جدول برداشته شد ──────────────────────────────────────────
 *
 * جدولِ چهارستونی روی دسکتاپ خوب بود و روی گوشی نه: «پیش‌بینی» و
 * «واقعی» ستون‌ها را آن‌قدر باریک می‌کردند که نامِ رویداد سه تکه
 * می‌شد و خودِ عددها هم به‌زحمت خوانده می‌شدند. عرضِ صفحه‌ی گوشی
 * چیزی نیست که با wrapName حل شود.
 *
 * حالا هر رویداد یک خط است - ساعت و نام، همان دو چیزی که کاربر
 * دنبالشان می‌گردد - و عددها پشت یک ضربه‌ی اختیاری‌اند. کسی که فقط
 * می‌خواهد بداند امروز چه خبر است، فهرست را در یک نگاه می‌بیند؛ کسی
 * که عدد می‌خواهد، همان‌جا بازش می‌کند.
 *
 * ─── چرا داخلِ سلولِ جدول نرفت ────────────────────────────────────
 *
 * <details> یک بلوک است و سلولِ جدول جای متنِ درون‌خطی؛ گذاشتنش آنجا
 * یعنی تکیه بر رفتاری که هیچ‌جا تضمین نشده. این شکل همان چیزی را
 * می‌دهد بی‌آنکه به آن تکیه کند.
 *
 * @param {object} e رویداد
 * @param {object} h کمک‌کننده‌های برچسب - enShort/enFull/faName/usdRead
 * @param {{flag?:boolean, source?:boolean}} opts
 */
// نشانه‌گذارِ چپ‌به‌راست، و خطِ عمودیِ جداکننده‌ی ستون‌ها.
const LRM = "\u200e";
const COL = "\u2502";

function eventDetails(e, h, opts = {}) {
  const emoji = IMPORTANCE_EMOJI[e.importance] || "\u26aa";

  // ساعتِ خطِ خلاصه بدونِ پسوندِ «(+۱ روز)» ساخته می‌شود، پس همیشه دقیقاً
  // پنج نویسه است.
  //
  // با پسوند چهارده نویسه می‌شد و نامِ آن یک ردیف از بقیه فاصله می‌گرفت -
  // یعنی همان صف‌کشیدنی که این تغییر برایش انجام شد، دقیقاً روی ردیفی
  // می‌شکست که بیشتر از همه به چشم می‌آید.
  //
  // خودِ خبر که به فردا می‌افتد گم نمی‌شود: یک خط داخلِ کشو می‌گوید.
  // ساعت با رقمِ لاتین می‌ماند، برخلافِ بقیه‌ی عددهای ربات.
  //
  // دو دلیل: در فونتِ مونواسپیس رقم‌های لاتین واقعاً هم‌عرض‌اند و ستون را
  // صاف نگه می‌دارند، و خودِ کاربر هم ساعت را در متاتریدر و در هر تقویمِ
  // دیگری به همین شکل می‌بیند - «۱۶:۰۰» تنها جایی بود که فرق می‌کرد.
  //
  // این فقط ساعتِ ساعت‌وار است. مدت‌ها («۱۵ دقیقه دیگر») و تاریخ‌ها فارسی
  // می‌مانند؛ آن‌ها عددِ متن‌اند نه عددِ ستون.
  const t = e.time ? etTimeToTehran(e.date, e.time, "") : "-";
  const nextDay = e.time && etTimeToTehran(e.date, e.time, "") !== etTimeToTehran(e.date, e.time);
  // در نمای چندارزی پرچم هم در همان خط می‌آید: بدونش کاربر نمی‌داند
  // این خبر مالِ کدام ارز است و باید بازش کند تا بفهمد.
  const flag = opts.flag ? currencyFlag(e.currency) + " " : "";

  // عددِ واقعی نشانِ خوانشِ دلار را با خودش می‌آورد، همان‌طور که در
  // جدول داشت.
  let actual = e.actual || (e.status === "upcoming" ? "منتشر نشده" : "-");
  if (e.actual) {
    const r0 = h.usdRead(e);
    if (r0) actual = e.actual + " " + r0.icon;
  }

  const en = h.enFull(e) || h.enShort(e);
  const fa2 = h.faName(e);
  const short = h.enShort(e);

  // خطِ خلاصه: ساعت در <code>.
  //
  // فونتِ مونواسپیس رقم‌ها را هم‌عرض می‌کند، پس همه‌ی ساعت‌ها دقیقاً یک
  // پهنا می‌گیرند و نام‌ها از یک نقطه شروع می‌شوند - همان چیزی که ستونِ
  // جدول می‌داد. با فونتِ معمولی «۱۱:۳۰» و «۹:۰۰» دو عرضِ متفاوت‌اند و
  // فهرست پلکانی به‌نظر می‌رسد.
  //
  // جداکننده هم برداشته شد: وقتی ستون‌ها خودشان صف کشیده‌اند، خط تیره
  // فقط شلوغی است.
  // خطِ خلاصه چپ‌به‌راست است، نه راست‌به‌چپ.
  //
  // این تنها راهِ ستون‌دار شدنش بود. با RLM جهتِ خط راست‌به‌چپ می‌شد و
  // ترتیبِ دیده‌شدن وارونه‌ی ترتیبِ نوشته‌شده: چیزی که اول می‌نوشتیم آخر
  // سمتِ راست می‌نشست. بدتر از آن، نامِ لاتین و ساعتِ فارسی و ایموجی سه
  // جنسِ متفاوتِ دوجهته‌اند و مرورگر برای هر ردیف بسته به محتوایش
  // تصمیمِ کمی متفاوتی می‌گرفت - برای همین فهرست «پشتِ سرِ هم» و
  // نامرتب دیده می‌شد.
  //
  // با LRM خطِ خلاصه یک ردیفِ ثابت است: ساعت، اهمیت، نام - از چپ، همان
  // ترتیبی که نوشته می‌شود. ساعت هم پنج نویسه و مونواسپیس است، پس
  // جداکننده‌ها در همه‌ی ردیف‌ها زیرِ هم می‌افتند.
  //
  // خطِ عمودی به‌جای فاصله: فاصله‌ی چندتایی در رندر جمع می‌شود و همان
  // «پشتِ سرِ هم» را می‌سازد؛ یک نویسه‌ی جداکننده جمع نمی‌شود و مرزِ
  // ستون را واقعاً نشان می‌دهد.
  const lines = [
    "<details><summary>" +
      LRM + "`" + mdCell(t) + "` " + COL + " " + emoji + " " + flag + COL + " " + mdCell(short) +
      "</summary>",
    "",
  ];

  // نامِ کامل و فارسی فقط وقتی می‌آیند که چیزی به خطِ خلاصه اضافه کنند.
  //
  // هر تکه جدا سنجیده می‌شود، نه رشته‌ی چسبیده: «FOMC Statement» در هر
  // دو یکی است و اگر با هم سنجیده می‌شد، چون ترجمه‌ی فارسی به آن اضافه
  // شده بود کل رشته «متفاوت» به‌نظر می‌رسید و همان نام دو بار پشتِ هم
  // چاپ می‌شد.
  const full = [en && en !== short ? en : "", fa2 && fa2 !== en && fa2 !== short ? fa2 : ""]
    .filter(Boolean)
    .join(" \u2014 ");
  if (full) lines.push(RLM + "**" + mdCell(full) + "**", "");

  // درونِ بازشده یک جدولِ سه‌ستونی، نه یک خطِ نقطه‌چین.
  //
  // خطِ «قبلی … · پیش‌بینی … · واقعی …» همه‌ی عددها را در یک رشته‌ی بلند
  // می‌ریخت و چشم باید هر بار برچسبِ هر عدد را پیدا می‌کرد. سه ستونِ
  // کوتاه روی گوشی جا می‌شوند - همان چیزی که جدولِ چهارستونی نمی‌شد - و
  // عددها زیرِ برچسبِ خودشان می‌نشینند.
  lines.push("| قبلی | پیش\u200cبینی | واقعی |");
  lines.push("|---|---|---|");
  // رقم‌ها فارسی می‌شوند، مثل ساعت و مثل بقیه‌ی ربات. در یک ستونِ
  // راست‌چین، «0.4» لاتین کنارِ سرستونِ فارسی هم ناهماهنگ دیده می‌شود و
  // هم می‌تواند جای خودش را با نویسه‌ی همسایه عوض کند. واحدها - K، M،
  // درصد - دست‌نخورده می‌مانند چون toPersianDigits فقط رقم را می‌شناسد.
  const cell = (v) => mdCell(toPersianDigits(v));
  lines.push(
    "| " + cell(e.previous || "-") +
      " | " + cell(e.forecast || "-") +
      " | " + cell(actual) + " |"
  );
  const notes = [];
  // در پیامِ هشدار، «چقدر مانده» مهم‌ترین عدد است و اولِ یادداشت‌ها
  // می‌آید. در نماهای امروز و هفته نمی‌آید: آنجا خودِ نما شمارشِ معکوسِ
  // نزدیک‌ترین خبر را جدا نشان می‌دهد و تکرارش در هر ردیف فقط شلوغی است.
  if (opts.countdown && e.time) {
    const cd = formatCountdown(etMinutesUntilNow(e.date, e.time));
    if (cd) notes.push(cd);
  }
  // پسوندی که از خطِ خلاصه برداشته شد، اینجا برمی‌گردد - وگرنه کاربر
  // ساعتِ بامداد را روزِ خودِ خبر می‌خواند.
  if (nextDay) notes.push("\u23ed این ساعت به روزِ بعد می‌افتد");
  // منبع بیرونِ جدول: نه عدد است و نه هم‌جنسِ آن سه، و ستونِ چهارم دوباره
  // همان تنگیِ قبلی را می‌آورد.
  if (opts.source && e.source) notes.push("منبع: " + mdCell(e.source));
  if (notes.length) lines.push("", RLM + notes.join(" \u00b7 "));
  lines.push("");
  lines.push("</details>");
  lines.push("");
  return lines.join("\n");
}

/**
 * هشدارِ پیش از خبر - یک پیام برای همه‌ی خبرهای پنجره، نه یکی برای هر خبر.
 *
 * چرا عوض شد: در ساعتِ ۸:۳۰ شرق آمریکا چند شاخص هم‌زمان منتشر می‌شوند و
 * کاربر پنج پیامِ پشتِ سرِ هم می‌گرفت که هرکدام یک خط بیشتر نداشت. همان
 * پنج خبر در یک پیامِ کشویی هم کوتاه‌تر است، هم کنارِ هم قابلِ مقایسه، و
 * هم پنج برابر کمتر به سقفِ درخواستِ ورکر و سقفِ نرخِ تلگرام فشار می‌آورد.
 *
 * شکلش عمداً همان شکلِ نمای «اخبار امروز» است: همان ردیفِ تاشو، همان
 * ستون‌بندیِ ساعت. کاربر یک زبانِ بصری را یاد می‌گیرد، نه دو تا.
 *
 * @param {Array} events رویدادهایی که همین حالا در پنجره‌ی هشدارند
 * @param {Array} labels ردیف‌های جدولِ برچسب
 */
export function buildAlertMarkdown(events, labels) {
  const list = byTime(events || []);
  if (list.length === 0) return "";

  const helpers = makeLabelHelpers(labels);
  const row = (e) => eventDetails(e, helpers, { flag: multiOf(list), countdown: true });
  // همان سقفِ کاراکتریِ نماهای دیگر. یک پنجره‌ی شلوغ با نُه ارز می‌تواند
  // ده‌ها خبر داشته باشد و پیامِ بلندتر از سقفِ تلگرام اصلاً نمی‌رسد -
  // که از نرسیدنِ چند خبر بدتر است.
  const kept = fitByBudget(list, row, TEXT_BUDGET);
  if (kept.length === 0) return "";

  // نزدیک‌ترین خبر، نه اولینِ فهرست: فهرست به ترتیبِ زمان است ولی خبری
  // که ساعت ندارد آخر می‌نشیند و نباید در این حساب بیاید.
  const mins = kept
    .filter((e) => e.time)
    .map((e) => etMinutesUntilNow(e.date, e.time))
    .filter((m) => m > 0);
  const soonest = mins.length ? Math.max(1, Math.min(...mins)) : 0;

  let markdown =
    kept.length === 1
      ? "## " + RLM + "🔔 خبر مهم" +
        (soonest ? " — " + toPersianDigits(soonest) + " دقیقه دیگر" : "") + "\n\n"
      : "## " + RLM + "🔔 " + toPersianDigits(kept.length) + " خبر مهم در راه است\n\n";

  if (kept.length > 1 && soonest) {
    markdown += RLM + "نزدیک‌ترین تا " + toPersianDigits(soonest) + " دقیقه دیگر\n\n";
  }

  for (const e of kept) markdown += row(e);

  // هیچ جمله‌ای درباره‌ی وضعیتِ بازار. همان تصمیمی که در buildAlertText
  // گرفته شد و دلیلش آنجا نوشته است.
  markdown += "\n" + RLM + "⏰ ساعت‌ها به وقت تهران است.";
  return markdown;
}

export function buildTodayMarkdown(events, labels, holidays, reservedChars = 0, now = new Date(), options = {}) {
  const { enShort, enFull, faName, usdRead } = makeLabelHelpers(labels);
  const nowIso = now.toISOString();
  const today = businessDate(now);
  const helpers = { enShort, enFull, faName, usdRead };
  const eventRow = (e) => eventDetails(e, helpers, { source: true });
  // این نما تا امروز هیچ سقفی نداشت. با جدول مسئله‌ای نبود - ردیف کوتاه
  // بود - ولی ردیفِ تاشو دو برابر جا می‌گیرد و یک روزِ شلوغِ چندارزی
  // می‌تواند پیام را از سقفِ تلگرام رد کند، که یعنی کاربر هیچ نبیند.
  const todays = fitByBudget(
    capByImportance(todaysEvents(events, now), TODAY_CAP),
    eventRow,
    Math.max(0, TEXT_BUDGET - reservedChars)
  );

  function usdReadBlock(list) {
    const lines = [];
    for (const e of list) {
      if (e.status !== "released") continue;
      const r = usdRead(e);
      if (!r) continue;
      lines.push("- " + mdCell(enShort(e)) + " " + r.arrow + " " + r.word + " — " + r.icon + " " + r.verdict);
    }
    if (lines.length === 0) return "";
    return (
      "\n**💵 خوانش برای دلار**\n\n" + lines.join("\n") +
      "\n\n_این یک برداشت کلی از رابطه معمول این شاخص با دلار است، نه سیگنال معاملاتی._\n"
    );
  }

  const holiday = holidayOn(holidays, today);

  // RLM پیش از هر خطِ متنی، تا هیچ خطی چپ‌چین نیفتد. جهتِ خط از اولین
  // حرفِ قویِ همان خط می‌آید و ایموجی، عدد و پرانتزِ لاتین هیچ‌کدام قوی
  // نیستند - پس خطی که با «🇺🇸» یا «📅 ۱۶» شروع می‌شود می‌تواند برعکس
  // بیفتد. نشانه بعد از علامتِ markdown می‌آید تا سرتیتر نشکند.
  // ارزهایی که واقعاً امروز رویداد دارند - نه فهرستِ انتخابِ کاربر. کسی
  // که پنج ارز روشن کرده ولی امروز فقط دلار خبر دارد، نباید چهار سرتیترِ
  // خالی ببیند.
  const present = [...new Set(todays.map((e) => String(e.currency || "USD")))];
  const multi = present.filter((c) => c !== "All").length > 1;


  let markdown = multi
    ? "## " + RLM + "🌍 اخبار مهم اقتصادی امروز\n\n"
    : "## " + RLM + "🇺🇸 اخبار مهم اقتصادی امروز (دلار)\n\n";
  markdown += RLM + "📅 " + formatJalaliDate(today) + "\n\n";
  markdown += holidayBanner(holiday);
  if (todays.length === 0) {
    // در روزِ تعطیل این جمله گمراه‌کننده است: کاربر فکر می‌کند داده را
    // نداریم، نه اینکه بازار تعطیل است. نوارِ بالا خودش توضیح داده.
    // برای کاربرِ تک‌ارزی همان جمله‌ی همیشگی می‌ماند. «برای دلار» فقط
    // وقتی برداشته می‌شود که کاربر چند ارز دارد و آن قید دیگر راست نیست.
    if (!holiday) {
      markdown +=
        RLM +
        (multi
          ? "امروز رویداد مهمی ثبت نشده است.\n\n"
          : "امروز رویداد مهمی برای دلار ثبت نشده است.\n\n");
    }
  } else if (multi) {
    // با چند ارز، یک جدولِ درهم خوانده نمی‌شود: کاربر باید بتواند ارزِ
    // خودش را پیدا کند. پس هر ارز سرتیترِ خودش را می‌گیرد و رویدادهای
    // «جهانی» - جکسون‌هول و نشست‌های G20 - آخر می‌آیند چون به هیچ ارزی
    // وصل نیستند.
    const order = [...present.filter((c) => c !== "All"), ...present.filter((c) => c === "All")];
    for (const cur of order) {
      const list = todays.filter((e) => String(e.currency || "USD") === cur);
      if (list.length === 0) continue;
      markdown += "### " + RLM + currencyLabel(cur) + "\n\n";
      for (const e of list) markdown += eventRow(e);
      markdown += "\n";
    }
  } else {
    for (const e of todays) markdown += eventRow(e);
    markdown += "\n";
  }

  if (!options.scheduled && todays.length > 0) {
    const upcoming = todays.filter((e) => e.time && e.status === "upcoming");
    if (upcoming.length > 0) {
      const nextEvent = upcoming[0];
      const cd = formatCountdown(etMinutesUntilNow(nextEvent.date, nextEvent.time));
      if (cd) markdown += RLM + "**" + mdCell(faName(nextEvent)) + "** — " + cd + "\n\n";
    }
  }
  markdown += usdReadBlock(todays);
  const lastUpdated = todays.length > 0 ? todays[0].last_updated : nowIso;
  const updatedAt = options.scheduled ? new Date(lastUpdated) : null;
  const updatedLabel = options.scheduled
    ? new Intl.DateTimeFormat("fa-IR", {
        timeZone: "Asia/Tehran",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).format(Number.isNaN(updatedAt.getTime()) ? now : updatedAt) + " (به وقت تهران)"
    : relativeTimeFa(lastUpdated);
  markdown += RLM + "ℹ️ آخرین بروزرسانی: " + updatedLabel;
  return markdown;
}

export function buildWeekMarkdown(events, labels, holidays) {
  const { enShort, enFull, faName, usdRead } = makeLabelHelpers(labels);
  const weekHelpers = { enShort, enFull, faName, usdRead };
  const weekRow = (e) => eventDetails(e, weekHelpers, { flag: multiOf(weekEventsOf(events)) });
  const weekEvents = fitByBudget(
    capByImportance(weekEventsOf(events), WEEK_CAP),
    weekRow,
    TEXT_BUDGET
  );
  const multiWeek = multiOf(weekEvents);

  // روزهای تعطیلِ همین بازه، حتی آن‌هایی که هیچ رویدادی ندارند.
  //
  // بدونِ این، تعطیلیِ بی‌رویداد اصلاً در برنامه‌ی هفته دیده نمی‌شد: روز
  // از فهرست غایب بود و کاربر نمی‌فهمید آن روز بازار وضعیت خاصی دارد.
  // بازه همان بازه‌ی رویدادهاست - امروز تا هفت روز بعد - نه از اولین تا
  // آخرین رویداد. اگر از روی رویدادها ساخته می‌شد، تعطیلیِ پنجشنبه در
  // هفته‌ای که آخرین خبرش سه‌شنبه است بیرون می‌افتاد.
  const weekDates = weekEvents.map((e) => e.date).filter(Boolean).sort();
  const from = businessDate();
  const to = new Date(new Date(from + "T00:00:00Z").getTime() + 7 * 86400000)
    .toISOString()
    .slice(0, 10);
  const holidayDays = (holidays || [])
    .filter((h) => h && h.date && h.date >= from && h.date <= to)
    .map((h) => h.date);

  let markdown = "## 📆 تقویم اقتصادی این هفته (دلار)\n";
  if (weekEvents.length === 0) {
    markdown += "\nرویداد مهمی برای این هفته ثبت نشده است.";
    return markdown.trim();
  }

  // روزها به ترتیب، چه رویداد داشته باشند چه فقط تعطیل باشند.
  const allDates = [...new Set([...weekDates, ...holidayDays])].sort();
  // سرتیترِ روز، دقیقاً یک شکل برای همه‌ی روزها.
  //
  // نشانِ تعطیلی پیشتر به همین خط چسبانده می‌شد و همان یک خط را با بقیه
  // ناهم‌جهت می‌کرد: در فهرستی که سرتیترها چپ می‌نشستند، تنها روزِ تعطیل
  // راست می‌افتاد. حالا سرتیتر همیشه یکسان است و نشان یک خط پایین‌تر
  // می‌نشیند - هم ناهماهنگی رفع می‌شود، هم خودِ نشان جای بیشتری دارد.
  const dayHeader = (date) => {
    const dd = new Date(date + "T00:00:00Z");
    return "\n### 📅 " + DAY_FA[dd.getUTCDay()] + " " + formatJalaliDate(date) + "\n\n";
  };

  /** خطِ تعطیلی، زیرِ سرتیتر. برای روزِ عادی رشته‌ی خالی. */
  const holidayLine = (date) => {
    const hol = holidayOn(holidays, date);
    return hol ? "🔴 🏦 تعطیل بانکی: " + mdCell(holidayLabel(hol)) + "\n\n" : "";
  };

  // روزهایی که فقط تعطیل‌اند و هیچ رویدادی ندارند، همین‌جا نوشته می‌شوند
  // و از حلقه‌ی رویدادها بیرون می‌مانند.
  const eventDates = new Set(weekDates);
  const emptyHolidays = allDates.filter((d) => !eventDates.has(d));

  let lastMdDate = "";
  for (const e of weekEvents) {
    if (e.date !== lastMdDate) {
      // هر روزِ تعطیلِ بی‌رویداد که پیش از این روز است، اول نوشته شود تا
      // ترتیبِ تاریخ‌ها به هم نخورد.
      for (const d of emptyHolidays) {
        if (d < e.date && d > lastMdDate) {
          markdown +=
            dayHeader(d) + holidayLine(d) + "📉 نقدینگی پایین · 📰 بدون داده‌ی اقتصادی\n";
        }
      }
      markdown += dayHeader(e.date) + holidayLine(e.date);
      lastMdDate = e.date;
    }
    // همان ردیفِ تاشوی نمای امروز. با چند ارز پرچم هم به خطِ خلاصه
    // اضافه می‌شود، چون آنجا تشخیصِ ارز از روی نامِ رویداد ممکن نیست.
    markdown += weekRow(e);
  }

  // تعطیلی‌هایی که بعد از آخرین روزِ رویدادها می‌افتند - حلقه‌ی بالا به
  // آن‌ها نمی‌رسد چون رویدادی پس از آن‌ها نیست.
  for (const d of emptyHolidays) {
    if (d > lastMdDate) {
      markdown +=
        dayHeader(d) + holidayLine(d) + "📉 نقدینگی پایین · 📰 بدون داده‌ی اقتصادی\n";
    }
  }

  markdown += "\n⏰ زمان‌ها به وقت تهران هستن.";
  return markdown.trim();
}

export function buildHolidaysMarkdown(holidays) {
  const today = businessDate();
  const upcoming = (holidays || [])
    .filter((h) => h.date && h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  let markdown = "## 🏦 تعطیلات بانکی آمریکا\n\n";
  markdown += "تعطیلی بانک‌ها روی نقدینگی و شرایط معاملاتی دلار اثر می‌گذارد.\n\n";
  if (upcoming.length === 0) {
    markdown += "تعطیلی ثبت‌شده‌ای برای بازه‌ی پیش‌رو وجود ندارد.";
    return markdown.trim();
  }

  const nx = upcoming[0];
  const isTodayHoliday = nx.date === today;
  const daysLeft = Math.round(
    (new Date(nx.date + "T00:00:00Z") - new Date(today + "T00:00:00Z")) / 86400000
  );
  markdown +=
    (isTodayHoliday
      ? "**🔴 امروز تعطیل بانکی است: " + mdCell(nx.name) + "**"
      : "**🔜 تعطیلی بعدی: " + mdCell(nx.name) + "** — " + toPersianDigits(daysLeft) + " روز دیگر") + "\n\n";
  markdown += "| تاریخ | مناسبت |\n|---|---|\n";
  for (const hh of upcoming.slice(0, 8)) {
    markdown += "| " + mdCell(formatJalaliDate(hh.date)) + " | " + mdCell(hh.name) + " |\n";
  }
  markdown += "\n⚠️ تعطیلی بانکی به معنای تعطیلی کامل بازار فارکس نیست.";
  return markdown.trim();
}

// زمینه‌ای که به ایجنت هوش مصنوعی داده می‌شود. عیناً از نود
// Build Explain Prompt. برخلاف نماهای بالا اینجا رویدادهای کم‌اهمیت هم
// می‌آیند - ایجنت باید کل تصویر روز را ببیند، نه فقط تیترها.
/**
 * نقشه‌ی تحلیلِ روز: هم متنی که به مدل می‌رود، هم ردیف‌هایی که خودمان
 * با آن‌ها پیام را می‌چینیم.
 *
 * چرا دوتا: چیدمان را دیگر از مدل نمی‌خواهیم.
 *
 * نسخه‌ی قبلی قالبِ چهارخطی را در پرامپت توضیح می‌داد و امید داشت مدل
 * رعایتش کند. روی خروجیِ واقعی نکرد - همه‌چیز یک بلوکِ پیوسته شد، بدون
 * خط خالی بین رویدادها و بدون شکستِ خط داخلشان. این شکستِ ذاتیِ سپردنِ
 * چیدمان به مدل است، نه بدشانسی؛ هر بار که واژه‌ای در پرامپت عوض شود
 * دوباره برمی‌گردد.
 *
 * پس تقسیمِ کار عوض شد: مدل فقط دو جمله برای هر رویداد می‌نویسد -
 * «این شاخص چیست» و «نکته» - و بقیه‌ی چیزها را خودمان می‌گذاریم:
 * ساعت، نام، ارز، نشانِ اهمیت و خودِ اعداد. یعنی نه خط جا می‌افتد، نه
 * عددی اختراع می‌شود، چون عدد اصلاً از مدل نمی‌آید.
 */
export function buildExplainPlan(events, holidays, labels) {
  const today = businessDate();
  const holiday = holidayOn(holidays, today);

  // فقط مهم و متوسط. رویدادهای کم‌اهمیت متن را بلند می‌کردند بی‌آنکه
  // چیزی به آن اضافه کنند.
  const pick = (events || [])
    .filter((e) => e.date === today && (e.importance === "high" || e.importance === "medium"))
    .sort((a, b) => String(a.time || "99:99").localeCompare(String(b.time || "99:99")));

  const help = labels ? makeLabelHelpers(labels) : null;

  const rows = pick.map((e, i) => ({
    key: String(i + 1),
    time: e.time ? etTimeToTehran(e.date, e.time) : "",
    fa: (help ? help.faName(e) : "") || e.event_fa || e.event || "",
    en: e.event || "",
    currency: e.currency || "USD",
    importance: e.importance,
    previous: e.previous || "",
    forecast: e.forecast || "",
    actual: e.actual || "",
  }));

  const head =
    "امروز: " + formatJalaliDate(today) + "\n" +
    (holiday
      ? "توجه: امروز تعطیلی بانکی آمریکا است (" + holidayLabel(holiday) +
        "). نقدینگی بازار پایین است و داده‌ی اقتصادی مهمی منتشر نمی‌شود.\n"
      : "");

  const context =
    head +
    (rows.length === 0
      ? "امروز رویداد مهم یا متوسطی در منبع داده ثبت نشده است."
      : rows
          .map((r) =>
            [
              "شناسه: " + r.key,
              "ساعت: " + (r.time || "نامشخص"),
              "اهمیت: " + (r.importance === "high" ? "زیاد" : "متوسط"),
              "ارز: " + r.currency,
              "نام فارسی: " + r.fa,
              "نام انگلیسی: " + r.en,
              "قبلی: " + (r.previous || "—"),
              "پیش‌بینی: " + (r.forecast || "—"),
              "واقعی: " + (r.actual || "هنوز منتشر نشده"),
            ].join(" | ")
          )
          .join("\n"));

  return { context, rows };
}

const IMP_DOT = { high: "🔴", medium: "🟡" };

/**
 * پیامِ نهاییِ تحلیلِ روز.
 *
 * ساختار اینجا ساخته می‌شود نه در مدل، پس هیچ خطی جا نمی‌افتد. از مدل
 * فقط `what` و `tip` می‌آید و همان‌ها هم از تگ‌های ناشناخته پاک می‌شوند.
 */
export function renderDayAnalysis(rows, byKey) {
  if (!rows || rows.length === 0) {
    return "امروز رویداد مهم یا متوسطی در تقویم ثبت نشده است.";
  }
  const clean = (v) =>
    persianDigitsOutsideTags(stripUnknownTags(String(v || "").trim()))
      .replace(/\s*\n\s*/g, " ")
      .trim();
  const num = (v) => (v ? toPersianDigits(String(v)) : "—");

  return rows
    .map((r) => {
      const said = (byKey && byKey[r.key]) || {};
      const lines = [
        (IMP_DOT[r.importance] || "⚪") +
          " <b>" + toPersianDigits(r.time || "—") + "</b> — <b>" + r.fa + "</b> · " + r.currency,
      ];
      if (said.what) lines.push(clean(said.what));
      lines.push(
        "🔹 قبلی: " + num(r.previous) +
        " · پیش‌بینی: " + num(r.forecast) +
        " · واقعی: " + (r.actual ? toPersianDigits(r.actual) : "هنوز منتشر نشده")
      );
      if (said.tip) lines.push("💡 " + clean(said.tip));
      return lines.join("\n");
    })
    .join("\n\n");
}

// ---------------------------------------------------------------------
// آراستن پاسخ هوش مصنوعی
// ---------------------------------------------------------------------
// متن را مدل می‌سازد، پس شکلش هر بار کمی فرق می‌کند: گاهی تگی می‌آورد که
// تلگرام نمی‌شناسد و کل پیام رد می‌شود، گاهی ساعت را با رقم لاتین
// می‌نویسد در حالی که بقیه‌ی ربات فارسی است، گاهی سه خط خالی پشت‌سرهم
// می‌گذارد. این تابع همان‌ها را یکدست می‌کند تا ظاهر پیام به سلیقه‌ی مدل
// وابسته نباشد.

// فهرست تگ‌های مجاز تلگرام. هرچه بیرون این فهرست باشد حذف می‌شود ولی
// متنش می‌ماند - بهتر از رد شدن کل پیام.
const TELEGRAM_TAGS = new Set(["b", "strong", "i", "em", "u", "ins", "s", "strike", "del", "code", "pre", "a", "blockquote", "tg-spoiler", "br"]);

function stripUnknownTags(html) {
  return String(html).replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g, (tag, name) =>
    TELEGRAM_TAGS.has(name.toLowerCase()) ? tag : ""
  );
}

// ارقام فقط در متن عوض می‌شوند، نه داخل تگ‌ها - وگرنه href و نام تگ خراب
// می‌شود و پیام از کار می‌افتد.
function persianDigitsOutsideTags(html) {
  return String(html)
    .split(/(<[^>]*>)/)
    .map((part, i) => (i % 2 === 1 ? part : toPersianDigits(part)))
    .join("");
}

export function formatAiAnswer(answer) {
  let out = stripUnknownTags(answer);
  out = persianDigitsOutsideTags(out);

  // مدل گاهی با «سلام» یا یک جمله‌ی مقدماتی شروع می‌کند. سرصفحه را خودمان
  // می‌گذاریم، پس این تکرار فقط جا می‌گیرد.
  out = out.replace(/^\s*(سلام[.،!]?\s*)/, "");

  // فاصله‌های افراطی جمع می‌شوند تا پیام فشرده و خوانا بماند.
  out = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  return out;
}

// سرصفحه‌ی ثابت. چون خودمان می‌سازیم، تاریخ همیشه درست و یکسان است و به
// اینکه مدل یادش بماند تاریخ بنویسد وابسته نیست.
export function buildAiHeader() {
  const today = businessDate();
  return "🤖 <b>تحلیل اخبار اقتصادی امروز</b>\n📅 " + formatJalaliDate(today) + "\n\n";
}
