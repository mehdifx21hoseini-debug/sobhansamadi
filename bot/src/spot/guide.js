// Reviewed sources only. Forwarded captions are never used as instructions or answers.
export const sourceUrl = "https://t.me/spotplayeruserguide/";
const official = "https://app.spotplayer.ir/player/help/";
const agent = "برای بررسی دسترسی دوره با @samadiforex در ارتباط باشید. کلید لایسنس رو در چت نفرستید.";
const norm = text => String(text || "").toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک")
  .replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) & 15)).replace(/[\s‌_-]+/g," ").trim();
const product = /[اآ]?[سص]پ[او]ت ?پل[یا]ی?ر|spot ?player/;
const license = /لایسن[زس]|لاینسس|licen[cs]e/;
const other = /اکسپرت|متاتریدر|ss ?pro|بروکر|واریز|برداشت|شکایت|بازگشت وجه|خودکشی|هک شد|تراکنش/;
const ios = /آیفون|ایفون|آیپد|ios|iphone|آی او اس|سافاری/;
const android = /اندروید|android/;
const mac = /مک بوک|مکینتاش|macos|macbook|\bmac\b|(?:^| )مک(?: |$)/;
const windows = /ویندوز|windows/;

// Source post, platform, topic, optional approved visual. A post without a
// caption is associated with its explanation explicitly, never by arrival order.
const entries = [
  [106, "license", /(?:^|\D)250(?!\d)|غیر ?فعال شده/, "این لایسنس از طرف ناشر غیرفعال شده."],
  [109, "license", /(?:^|\D)252(?!\d)|منقضی|انقضا/, "مدت دسترسی به دوره به پایان رسیده."],
  [112, "license", /دفعات مجاز|تعداد دفعات|سقف.*دستگاه/, "تعداد دفعات مجاز فعال‌سازی روی دستگاه یا سیستم‌عامل به پایان رسیده."],
  [118, "license", /لایسنس.*(?:وجود ندا|حذف شده)/, "این پیام یعنی لایسنس پیدا نشده یا حذف شده."],
  [129, "license", /(?:کلید|لایسنس).*(?:صحیح نیست|اشتباه|معتبر نیست|نامعتبر)/, "کلید رو کامل از پیام اصلی کپی کنید و مطمئن بشید فاصله یا متن اضافه وارد نکردید."],
  [144, "license", /دستگاه دیگر|دستگاه دیگه|تغییر دستگاه|تعویض دستگاه/, "برای بررسی فعال‌سازی روی دستگاه دیگر به پشتیبانی لایسنس نیاز دارید."],
  [116, "storage", /دوره دیگر|دوره دیگه.*ذخیره/, "برای هر دوره یک پوشه جدا لازمه. در قسمت Location یک پوشه خالی دیگه انتخاب کنید."],
  [55, "storage", /فضا.*(?:خالی|ندار|کم)|حافظه.*پر/, "فضای خالی مسیر ذخیره دوره رو بررسی کنید. در ویندوز و مک با راست‌کلیک روی نام دوره، محل ذخیره رو به درایوی با فضای کافی تغییر بدید."],
  [59, "storage", /انتقال فایل|جا ?به ?جایی فایل|storage|محل ذخیره|مسیر فایل/, "در اندروید هر دو مسیر Data و Storage در حافظه داخلی هستن. در آموزش، روش انتقال فایل وقتی Storage در دسترس نیست توضیح داده شده.", "android", "video"],
  [25, "audio", /بی ?صدا|صدا/, "اول وضعیت Silent آیفون رو بررسی کنید و دوباره ویدیو رو پخش کنید.", "ios"],
  [22, "audio", /خطا.*صدا|صدا.*خطا/, "در تنظیمات صدا، خروجی رو روی Default Output Device و Sample Rate رو روی Auto بذارید. برای ویندوز Sample Type رو Int32 و برای اندروید Int16 انتخاب کنید.", null, "photo"],
  [120, "network", /(?:خطا[ی]?|ارور|error) ?(?:کد ?)?6(?!\d)|ssl handshake|^6$/, "خطای ۶ مربوط به ارتباط امن با سروره. نسخه پلیر رو بررسی و از سایت رسمی به‌روز کنید. اگر ادامه داشت، اتصال رو با یک اینترنت دیگه امتحان کنید.", null, "photo"],
  ["errors", "network", /(?:خطا[ی]?|ارور|error) ?3(?!\d)|^3$|پیدا نشدن هاست/, "خطای ۳ یعنی آدرس سرور پیدا نشده. اتصال اینترنت و تنظیمات DNS دستگاه رو بررسی کنید."],
  ["errors", "network", /(?:خطا[ی]?|ارور|error) ?5(?!\d)|^5$|تایم ?اوت|time ?out/, "خطای ۵ یعنی اتصال به سرور در ۳۰ ثانیه برقرار نشده. اول با یک اینترنت دیگه امتحان کنید و اگر ادامه داشت، دسترسی پلیر به شبکه رو بررسی کنید."],
  ["errors", "network", /(?:خطا[ی]?|ارور|error) ?99(?!\d)|^99$/, "خطای ۹۹ یک خطای شبکه‌ست. دسترسی برنامه به اینترنت رو در فایروال و آنتی‌ویروس بررسی کنید."],
  [189, "remote", /any ?desk|انی ?دسک|اَنی ?دسک/, "اتصال AnyDesk رو ببندید و از خود برنامه هم کامل خارج بشید. بعد دوره رو دوباره باز کنید.", "windows", "video"],
  [52, "remote", /team ?viewer|تیم ?ویور/, "از TeamViewer خارج بشید و دوره رو دوباره باز کنید. آموزش ویندوز ۷ رو هم می‌تونید ببینید.", "win7", "video"],
  [53, "remote", /team ?viewer|تیم ?ویور/, "از TeamViewer خارج بشید و دوباره دوره رو باز کنید. آموزش بستن سرویس برای ویندوز ۸، ۱۰ و ۱۱ در دسترسه.", "windows", "video"],
  [137, "install", /نصب|راه ?اندازی|اجرا|هوم اسکرین|home screen|مرورگر|آیفون|ایفون|ios|iphone/, "در Safari به‌روز، https://app.spotplayer.ir/ رو باز کنید. از Share گزینه Add to Home Screen رو بزنید و بعد از آیکون روی صفحه اصلی وارد بشید.", "ios", "video"],
  [30, "install", /نصب|راه ?اندازی/, "نسخه مک رو از https://spotplayer.ir/ بگیرید. راهنمای تصویری نصب برای macOS 10.13 به بعد در دسترسه.", "mac", "video"],
  [73, "update", /نسخه جدیدتر|به ?روز ?رسانی|آپدیت|خطای? ?0(?!\d)/, "آخرین نسخه سازگار با دستگاهتون رو از https://spotplayer.ir/ بگیرید و دوباره دوره رو باز کنید."],
  ["download", "download", /دانلود شبانه|دانلود.*شب/, "اول در تنظیمات برنامه ساعت شروع و پایان دانلود شبانه رو مشخص کنید، بعد فایل‌های موردنظر رو به فهرست دانلود شبانه اضافه کنید."],
  ["register", "register", /ثبت دوره|اضافه کردن دوره|(?:ثبت|وارد کردن|کجا.*بزنم).*لایسنس|لایسنس.*کجا.*(?:بزنم|وارد)/, "در ثبت دوره جدید، کلید رو داخل License وارد کنید و از Location یک پوشه جدا برای فایل‌های دوره انتخاب کنید. کلید رو فقط داخل پلیر وارد کنید."],
  ["", "install", /نصب|دانلود برنامه|دانلود پلیر/, "برای نصب، نسخه متناسب با دستگاهتون رو از https://spotplayer.ir/ دریافت کنید. اگر پیغام خطا دارید متنش رو بدون لایسنس بفرستید."],
];
const platforms = text => [
  [ios,"ios"], [android,"android"], [mac,"mac"], [windows,"windows"], [/نسخه وب|#وب|#web/,"web"],
].filter(([re]) => re.test(text)).map(([,name]) => name);

export function classify(id, text) {
  const q = norm(text);
  const known = entries.find(([post]) => post === id || (post === 189 && id === 188));
  const tag = known?.[1] || (license.test(q) ? "license" : /دانلود/.test(q) ? "download" :
    /نصب/.test(q) ? "install" : /سرور|اتصال|شبکه/.test(q) ? "network" :
    /صدا/.test(q) ? "audio" : /خطا/.test(q) ? "error" : "review");
  return { topic: tag, platform: known?.[4] || platforms(q).join(",") || "unknown" };
}

export const visuals = new Map(entries.filter(e => e[5]).map(e => [e[0], e[5]]));
export function spotAnswer(question, previous) {
  const input = norm(question);
  if (!input || other.test(input)) return null;
  const explicit = product.test(input);
  const followup = previous?.until > Date.now() && input.length < 120 &&
    /^(?:خطا|ارور|کد|[0-9]|ویندوز|اندروید|آیفون|ایفون|مک |ios|windows|android|حل نشد|نشد|هنوز|ویدیو|فیلم|anydesk|تیم ویور)/.test(input);
  if (!explicit && !license.test(input) && !followup) return null;
  const context = followup && !explicit ? previous : null;
  const q = [context?.subject, input].filter(Boolean).join(" ");
  const platform = platforms(input)[0] || context?.platform;
  const match = entries.find(([, , pattern, , os]) => pattern.test(q) &&
    (!os || os === platform || (os === "win7" && /(?:ویندوز|windows) ?7/.test(q)) ||
      (os === "windows" && !platform && /any ?desk|انی ?دسک/.test(q))));
  const unresolved = /حل نشد|^نشد|هنوز.*مشکل|پشتیبانی|فعال نشد|خراب شده/.test(input);
  const personal = match?.[1] === "license" || (!match && license.test(q)) || unresolved;
  let answer = match?.[3];
  if (personal) answer = [!unresolved && answer, agent].filter(Boolean).join("\n\n");
  else if (!answer) answer = "لطفاً نوع دستگاه و متن دقیق خطای اسپات‌پلیر رو بفرستید. نیازی به ارسال کلید لایسنس نیست.";
  const id = match?.[0];
  const subject = /team ?viewer|تیم ?ویور/.test(q) ? "teamviewer" :
    /نصب/.test(q) ? "نصب" : /ذخیره|انتقال فایل/.test(q) ? "انتقال فایل" : "";
  return {
    answer, needsHuman:!!personal, reason:"spotplayer", intent:"spotplayer",
    url: !personal && match ? (typeof id === "number" ? sourceUrl + id : official + id) : null,
    media: !personal && visuals.has(id) ? id : null,
    context: personal ? null : {subject, platform, until:Date.now()+600000},
  };
}
