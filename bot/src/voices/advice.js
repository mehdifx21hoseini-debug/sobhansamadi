import { voiceLabel } from "./labels.js";
import { catalog, norm, search, infer, interest } from "./catalog.js";

// Reviewed excerpts only. Never put untrusted captions or model output into FAQ instructions.
const clips = [
  [
    /اور ?ترید|اوور ?ترید|over ?trad|زیاد (?:ترید|معامله)|بیش از حد معامله|پشت سر هم معامله|معامله.*جبران|جبران.*معامله|معاملات زیاد/,
    84,
    27,
    "در بحث بیش‌معامله‌گری، مدرس نداشتن پلن معاملاتی و ماندن در بازار بدون فیلتر مشخص را مطرح می‌کند.",
  ],
  [
    /خارج از پلن|طبق پلن|پایبند.*پلن|پلن.*(?:سود|ضرر|رعایت)|بدون پلن/,
    486,
    0,
    "برای ارزیابی معامله اول بررسی کن که تصمیم مطابق پلن بوده یا خیر. سود یک معامله به‌تنهایی دلیل درست بودن تصمیم نیست.",
  ],
  [
    /کی.*سود مستمر|چقدر.*سود مستمر|چقدر.*سودده|زمان.*سود مستمر/,
    443,
    0,
    "به جای تعیین مدت ثابت برای رسیدن به سود مستمر، بر فرایند یادگیری و ادامه مسیر تمرکز کن.",
  ],
  [
    /ثبات رفتاری|ثابت قدم|ثبات.*معامله/,
    912,
    1062,
    "مدرس بر کار کردن روی ثبات رفتاری در مسیر یادگیری تأکید دارد.",
  ],
  [
    /بزرگترین درس|بزرگ ترین درس|ضرر سنگین.*احساس|هیجان.*ضرر/,
    947,
    0,
    "مدرس تجربه شخصی زیان در بازار را به‌عنوان بزرگ‌ترین درس خود مطرح می‌کند. این روایت پیشنهاد معاملاتی نیست.",
  ],
  [
    /صبح تا شب.*(?:ترید|معامله)|ساعت.*پشت (?:چارت|سیستم)/,
    912,
    252,
    "این تصور که معامله‌گر باید از صبح تا شب معامله کند، با آزادی زمانی سازگار نیست.",
  ],
];
export async function voiceAdvice(env, question) {
  const q = norm(question);
  if (
    !/تریدر|ترید|معامله|پلن|چارت|ویس|روانشناسی|سود مستمر|over ?trad/.test(q) ||
    /شکایت|خودکشی|خودم.*بکشم|پشتیبان|لایسنس|اکسپرت|واریز|برداشت|بروکر|متاتریدر|سیگنال|دوره|اسپات پلیر|ثبت نام|ssprox/.test(
      q,
    )
  )
    return null;
  const clip = clips.find(([pattern]) => pattern.test(q));
  if (
    !clip &&
    !/ویس|روانشناسی|انتقام|ترس|ضرر|طمع|استرس|احساسات|ثبات|ناامید|نشخوار|اعتماد به نفس/.test(
      q,
    )
  )
    return null;
  const list = await catalog(env);
  const x = clip ? list.find((x) => x.post === clip[1]) : search(list, q)[0];
  await interest(env, x?.topic || infer(q), "question").catch(() => {});
  if (!x) return null;
  const note = clip?.[3] || "";
  const mark = clip
    ? String(Math.floor(clip[2] / 60)).padStart(2, "0") +
      ":" +
      String(clip[2] % 60).padStart(2, "0")
    : "";
  return {
    x,
    note,
    mark,
    row: [
      {
        text:
          "🎧 " +
          voiceLabel(x.buttonTitle || x.title) +
          (mark ? " · " + mark : ""),
        callback_data: "V|play|" + x.id,
      },
    ],
  };
}
