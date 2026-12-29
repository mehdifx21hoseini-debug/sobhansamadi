import { recordCampaignClick, campaignClick, campaignNote } from "./content/bookCampaign.js";
import { privateCampaignReport } from "./content/bookCampaignReport.js";
import { bookNote } from "./content/bookPreviewFlow.js";
import { bookRecording, handleBookPreview } from "./content/bookPreview.js";
import { offerPhoto, photoCallback, photoText } from "./support/tradingPhoto.js";
import { collectSpot } from "./spot/archive.js";
import { dailyQuestions } from './support/daily.js';
import {businessStudentMiddleware} from './businessStudent/middleware.js';
import {acknowledgeFollowup} from './support/followup.js';
import {supportConversationMiddleware,supportConversationCallback} from './support/conversation.js';
import {isInvestorAdmin} from './studentImport/archiveAccess.js';
import {archiveGroupMiddleware} from './studentImport/archiveGroup.js';
import {archivePrivateMiddleware} from './studentImport/archivePrivate.js';
import { broadcastCommand, broadcastStatus, broadcastCancel, broadcastInput, broadcastCallback } from './broadcast/admin.js';
import { deliversContent, requireChannelMembership } from "./channelMembership.js";
import { Bot } from "grammy";
import { handleStart, handleHelp } from "./commands/start.js";
import {
  handleDiag,
  handleResetChannel,
  handleDeleteContent,
  handleEconSender,
  handleSetAnim,
  handleSetAnimFile,
  ANIM_FLOW,
} from "./commands/diag.js";
import { handleMembers } from "./commands/members.js";
import {
  handleEditCommand,
  showSectionList,
  openSectionPanel,
  startSectionText,
  startSectionPhoto,
  removeSectionPhoto,
  resetSectionToDefault,
  previewSection,
  cancelSectionEdit,
  handleSectionText,
  handleSectionPhoto,
} from "./commands/editor.js";
import {
  handleLabelsCommand,
  showLabelList,
  openLabelPanel,
  startLabelEdit,
  resetLabelToDefault,
  cancelLabelEdit,
  handleLabelText,
  showLabelRoot,
  showLabelGroup,
} from "./commands/labelEditor.js";
import { inlineRewrites } from "./content/buttonLabels.js";
import { linkRewrites } from "./content/botLinks.js";
import {
  handleLinksCommand,
  showLinkList,
  openLinkPanel,
  startLinkEdit,
  resetLinkToDefault,
  cancelLinkEdit,
  handleLinkText,
} from "./commands/linkEditor.js";
import {
  handleKbSync,
  handleKbList,
  handleKbAdd,
  handleKbDel,
} from "./commands/kb.js";
import { handleAiStats } from "./commands/aistats.js";
import { VOTE_PREFIX, recordVote } from "./ai/log.js";
import { mainMenuKeyboard, resolveMenuAction } from "./menu.js";
import { membershipGate } from "./membershipGate.js";
import { touchUser } from "./db.js";
import { isOwner, isCertAdmin } from "./owner.js";
import {
  handleCert,
  handleCertAssets,
  handleCertCallback,
  handleCertAsset,
  routeCertList,
  CERT_FLOW,
  CERT_STEP,
} from "./commands/cert.js";
import { handlePhones } from "./commands/phones.js";
import { handleUnanswered } from "./commands/unanswered.js";
import { isDbOutage, notifyOwner, USER_TEXT } from "./dbOutage.js";
import { ensureAdminCommands, CERT_COMMANDS, INVESTOR_COMMANDS } from "./commands/registry.js";
import { getUserState, clearUserState } from "./db.js";
import {
  sendEconCalendar,
  sendPendingSection,
  handleSectionListPage,
  openItemPanel,
  toggleContentHidden,
  confirmContentDelete,
  applyContentDelete,
  startContentRename,
  startContentRefile,
  cancelContentEdit,
  handleContentRenameText,
  handleContentRefile,
  handleEconCallback,
} from "./menuActions.js";
import { sendAbout, sendTrustedBroker, sendContact, sendBrokerVideo } from "./staticContent.js";
import { sendLearnMenu, sendToolsMenu, sendAboutUsMenu } from "./sections.js";
import { handleFreeText } from "./freeText.js";
import { voiceCallback, voiceText, voiceHome, legacyVoice } from "./voices/library.js";
import { collectPublic } from "./voices/ingest.js";
import { handleChannelPost } from "./content/ingest.js";
import { startSupport, handleQuestion, supportShortcut, guideCallback } from "./support.js";
import { startFlow as startRegistrationFlow, isFlowTextStep, courseCodeForLabel, isBackToMenu, handleCourseChoice, handleCourseStart, handleCourseBack, handleRealChoice, handleChoiceButton, handleFlowBack, handleConfirmEdit, handleEditBack, handleEditPick, handleText as handleFlowText, handleContact, handleConfirm, handleCancel } from "./registrationFlow.js";
import {
  sendLibrary,
  handleBookSelect,
  handleLibraryBack,
  sendExpert,
  sendExpertVideos,
  sendExpertGuide,
  handleExpertPlatform,
  sendFreeCoursesMenu,
  sendFreeIntro,
  sendFreeEq,
  handleContentRequest,
} from "./contentMenus.js";
import { requirePhone, handleGateContact, handleGateText, GATE_FLOW } from "./phoneGate.js";

// یک‌جا ساخته می‌شود تا هم روی Cloudflare Workers و هم (در صورت نیاز) در
// یک محیط دیگر قابل استفاده باشد. `env` (شامل env.DB) روی ctx.env قرار
// می‌گیرد تا همه‌ی ماژول‌ها بدون پاس دادن دستی بهش دسترسی داشته باشند.
const EMPTY_MAP = new Map();

export function createBot(token, env, botInfo, build = "?") {
  const bot = new Bot(token, botInfo ? { botInfo } : undefined);
  bot.api.config.use(async (prev, method, payload, signal) => {
    if (deliversContent(method)) await requireChannelMembership(env, payload?.chat_id);
    return prev(method, payload, signal);
  });

  // نامِ دکمه‌ها و لینک‌ها، در یک نقطه.
  //
  // این یک transformer است: هر فراخوانیِ API از اینجا رد می‌شود و سه
  // چیز پیش از رفتن به تلگرام بازنویسی می‌شود - متنِ دکمه‌های inline،
  // آدرسِ دکمه‌های لینک‌دار، و خودِ آدرس‌ها داخلِ متن و کپشن.
  //
  // چرا اینجا و نه در تک‌تکِ سازنده‌های کیبورد: آن دکمه‌ها در ده فایل
  // و ده‌ها تابعِ همگام ساخته می‌شوند. برای خواندنِ نامِ تازه باید هر
  // کدام async می‌شد و هر صداکننده‌اش await می‌گرفت - یک دیفِ بزرگ در
  // مسیرهایی که همه‌شان کار می‌کنند، فقط برای یک برچسب. اینجا یک قلاب
  // همه را می‌گیرد و هیچ سازنده‌ای دست نمی‌خورد.
  //
  // تطبیق از روی خودِ متنِ پیش‌فرض است، نه callback_data - دلیلش در
  // buttonLabels.js نوشته شده.
  //
  // هر خطایی بلعیده می‌شود: یک برچسب نباید جلوی رفتنِ پیام را بگیرد.
  bot.api.config.use(async (prev, method, payload, signal) => {
    try {
      const rows = payload && payload.reply_markup && payload.reply_markup.inline_keyboard;
      const hasButtons = Array.isArray(rows) && rows.length > 0;
      const hasText = payload && (typeof payload.text === "string" || typeof payload.caption === "string");
      if (hasButtons || hasText) {
        const [labels, links] = await Promise.all([
          hasButtons ? inlineRewrites(env) : EMPTY_MAP,
          linkRewrites(env),
        ]);

        if (hasButtons && (labels.size || links.size)) {
          for (const row of rows) {
            for (const b of row) {
              if (!b) continue;
              const t = labels.get(b.text);
              if (t) b.text = t;
              const u = links.get(b.url);
              if (u) b.url = u;
            }
          }
        }

        // و داخلِ خودِ متن. لینکِ بروکر فقط روی دکمه نیست - در کپشنِ
        // یکی از ویدیوهای آموزش هم نوشته شده، و کاربری که آن را کپی
        // می‌کند باید به همان جایی برسد که دکمه می‌برد.
        //
        // جای‌گزینیِ رشته‌ی کامل است نه الگو، پس چیزی جز خودِ همان
        // آدرس دست نمی‌خورد.
        if (hasText && links.size) {
          for (const field of ["text", "caption"]) {
            if (typeof payload[field] !== "string") continue;
            let v = payload[field];
            for (const [from, to] of links) {
              if (v.includes(from)) v = v.split(from).join(to);
            }
            payload[field] = v;
          }
        }
      }
    } catch (err) {
      console.error("بازنویسی نام دکمه‌ها و لینک‌ها:", err && err.message);
    }
    return prev(method, payload, signal);
  });

  bot.use(async (ctx, next) => {
    ctx.env = env;
    return next();
  });

  // ─── نگهبانِ قطعیِ دیتابیس ───────────────────────────────────────
  //
  // بیرونی‌ترین لایه، پیش از هر هندلر. اگر جایی در عمقِ کار دیتابیس
  // بگوید «در دسترس نیست»، کاربر یک پیامِ روشن می‌گیرد و مدیر یک بار
  // خبردار می‌شود - به‌جای اینکه ربات بی‌صدا بیفتد.
  //
  // چرا اینجا و نه در تک‌تک هندلرها: روزی که این اتفاق افتاد، هر هندلر
  // خطای خودش را گرفت و بلعید. هیچ‌کدام اشتباه نبودند؛ هیچ‌کدام هم
  // نمی‌دانستند که مشکل عمومی است. تشخیصِ «این یک قطعیِ کلی است» فقط از
  // جایی ممکن است که همه‌ی مسیرها از آن رد می‌شوند.
  //
  // خطاهای دیگر دست‌نخورده بالا می‌روند: یک باگ نباید پشتِ پیامِ
  // «شلوغی» پنهان شود.
  bot.use(async (ctx, next) => {
    try {
      return await next();
    } catch (err) {
      if (!isDbOutage(err)) throw err;
      console.error("قطعی دیتابیس:", err && err.message);
      notifyOwner(ctx.env, err).catch(() => {});
      // اگر همین هم نرسد کاری از دست ما برنمی‌آید - ولی دست‌کم تلاش
      // شده، و این تلاش به دیتابیس نیازی ندارد.
      await ctx.reply(USER_TEXT).catch(() => {});
      return undefined;
    }
  });

  bot.callbackQuery(/^PB27[|]/,recordCampaignClick);
  bot.use(bookRecording);
  bot.use(campaignNote);
  bot.use(bookNote);
  bot.use(businessStudentMiddleware());
  bot.use(archiveGroupMiddleware());
  bot.use(archivePrivateMiddleware());

  // پست‌های کانال پیش از دروازه‌ی عضویت می‌آیند: آن‌ها کاربر ندارند و
  // چک عضویت رویشان بی‌معنی است. اینجا هم هیچ پاسخی به کانال فرستاده
  // نمی‌شود؛ فقط فایل در کتابخانه می‌نشیند.
  bot.on(["channel_post", "edited_channel_post"], async (ctx) => {
    try {
      if (await collectSpot(ctx.env, ctx.update.channel_post || ctx.update.edited_channel_post)) return;
      if (!await collectPublic(ctx)) await handleChannelPost(ctx);
    } catch (err) {
      console.error("دریافت پست کانال شکست خورد:", err && err.message);
    }
  });

  // شمارشِ «اعضای ربات». پیش از دروازه است عمداً: کسی که پشت دروازه
  // مانده هم ربات را استارت کرده و باید در عدد بیاید.
  //
  // منتظرش نمی‌مانیم - یک نوشتنِ آماری نباید پاسخ به کاربر را کند کند.
  bot.use(async (ctx, next) => {
    const id = ctx.from && ctx.from.id;
    if (id && !ctx.from.is_bot) touchUser(ctx.env, id).catch(() => {});
    return next();
  });

  bot.use(membershipGate());
  bot.callbackQuery(/^PB27[|]/,campaignClick);
  bot.callbackQuery(/^P27R[|]/,privateCampaignReport);
  bot.command("podcast_stats",privateCampaignReport);
  bot.use(supportShortcut);
  bot.use(supportConversationMiddleware());
  bot.use(photoText);

  // میانبرهای مدیر در منوی «/» تلگرام. پیش از دروازه‌ی عضویت است چون
  // مدیر از آن معاف است و نباید منتظر بماند.
  bot.use(async (ctx, next) => {
    if (isOwner(ctx)) {
      // منتظرش نمی‌مانیم: این یک کار جانبی است و نباید پاسخ به مدیر را
      // پشت یک درخواست دیگر به تلگرام نگه دارد.
      ensureAdminCommands(ctx).catch(() => {});
    } else if (isCertAdmin(ctx)) {
      ensureAdminCommands(ctx, CERT_COMMANDS).catch(() => {});
    } else if (isInvestorAdmin(ctx)) {
      ensureAdminCommands(ctx, INVESTOR_COMMANDS).catch(() => {});
    }
    return next();
  });



  // Consume temporary student input before broadcast drafts, persistent forms or AI.
  // Student intake is group-only; private archive controls run before other flows.

  bot.command("broadcast", broadcastCommand);
  bot.command("broadcast_status", broadcastStatus);
  bot.command("broadcast_cancel", broadcastCancel);
  bot.use(broadcastCallback);
  bot.use(broadcastInput);

  bot.command("start", handleStart);
  bot.command("help", handleHelp);
  // فقط مدیر پاسخ می‌گیرد؛ برای بقیه انگار وجود ندارد.
  bot.command("diag", (ctx) => handleDiag(ctx, build));
  bot.command("resetchannel", handleResetChannel);
  bot.command("delete", handleDeleteContent);
  bot.command("edit", handleEditCommand);
  bot.command("labels", handleLabelsCommand);
  bot.command("links", handleLinksCommand);
  bot.command("kbsync", handleKbSync);
  bot.command("kblist", handleKbList);
  bot.command("kbadd", handleKbAdd);
  bot.command("kbdel", handleKbDel);
  bot.command("aistats", handleAiStats);
  bot.command("econsender", handleEconSender);
  bot.command("members", handleMembers);
  // خروجیِ اکسلِ شماره‌ها. فقط مدیرِ اصلی (نه «فقط گواهی»).
  bot.command("phones", handlePhones);
  // فهرستِ سوال‌های بی‌جوابِ دستیار (اکسل). فقط مدیرِ اصلی.
  bot.command("dailyquestions", dailyQuestions);
  bot.command("unanswered", handleUnanswered);
  // گواهیِ دانشجو. فقط مدیر؛ برای بقیه انگار وجود ندارد.
  bot.command("cert", handleCert);
  bot.command("certassets", handleCertAssets);
  // ثبتِ استیکر/گیفِ پایانِ ثبت‌نام. استیکر از کانال نمی‌آید چون کپشن
  // نمی‌گیرد، پس این یکی از چتِ خصوصیِ مدیر ثبت می‌شود.
  bot.command("setanim", handleSetAnim);

  bot.on("message:contact", async (ctx) => {
    // دروازه‌ی شماره پیش از مسیر ثبت‌نام چک می‌شود: هر دو با همان
    // دکمه‌ی «ارسال شماره موبایل» کار می‌کنند و بدون این تفکیک،
    // شماره‌ای که برای باز کردن دوره فرستاده شده به فرم ثبت‌نام می‌رفت.
    const state = await getUserState(ctx.env, ctx.from.id);
    if (state?.current_flow === GATE_FLOW) {
      await handleGateContact(ctx, state);
      return;
    }
    await handleContact(ctx);
  });

  // فایلی که مدیر برای جای‌گزینی می‌فرستد.
  //
  // خارج از فرم‌ها، برای پیام رسانه‌ای در چت خصوصی فقط متن سؤال را می‌خواهیم.
  bot.on(
    [
      "message:video_note",
      "message:voice",
      "message:audio",
      "message:video",
      "message:document",
      "message:photo",
      // استیکر فقط برای همین یک کار پذیرفته می‌شود؛ بدونِ حالتِ فعال
      // نادیده گرفته می‌شود مثلِ بقیه.
      "message:sticker",
      "message:animation",
    ],
    async (ctx) => {
      // فایل‌های گواهی (قالب و فونت‌ها): فقط از مدیر، و فقط اگر نامِ فایل
      // یکی از سه جایگاه باشد. بقیه‌ی فایل‌ها از همین‌جا رد نمی‌شوند.
      if (ctx.message.document && (await handleCertAsset(ctx))) return;
      const state = await getUserState(ctx.env, ctx.from.id);
      if (state?.current_flow === ANIM_FLOW && state.current_step === "ask_file") {
        await handleSetAnimFile(ctx);
        return;
      }
      if (state?.current_flow === "content_edit" && state.current_step === "ask_file") {
        await handleContentRefile(ctx, state);
        return;
      }
      if (state?.current_flow === "section_edit" && state.current_step === "ask_photo") {
        return handleSectionPhoto(ctx, state);
      }
      if (ctx.chat?.type === "private" && !ctx.message.sticker) {
        if (ctx.message.photo && (!state?.current_flow || state.current_flow === "faq"))
          return offerPhoto(ctx);
        const audio = ctx.message.voice || ctx.message.audio;
        return ctx.reply(audio
          ? "برای اینکه دقیق راهنمایی‌تون کنم، لطفاً سؤال صوتی رو کوتاه همین‌جا تایپ کنید."
          : "امکان بررسی محتوای فایل یا تصویر رو ندارم. لطفاً سؤال یا متن خطا رو بدون رمز و اطلاعات حساب همین‌جا تایپ کنید.");
      }
    }
  );

  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    const state = await getUserState(ctx.env, ctx.from.id);

    // نامِ تازه‌ی دکمه، پیش از هر مسیریابیِ دیگری.
    //
    // این یکی باید بالای resolveMenuAction بنشیند، برخلافِ بقیه‌ی
    // قدم‌های متنی: مدیری که دارد نامِ یک دکمه را می‌نویسد، محتمل است
    // چیزی بنویسد که خودش نامِ یک دکمه‌ی دیگر است. آن‌وقت action پیدا
    // می‌شد، منو باز می‌شد به‌جای ذخیره، و حالتِ ویرایش هم روی دوشِ
    // مدیر می‌ماند تا پیامِ بعدی‌اش را ببلعد.
    //
    // وقتی صریحاً در حالتِ «نام را بنویس» هستیم، هر چه نوشته شود همان
    // نام است - حتی اگر با نامِ دکمه‌ی دیگری یکی باشد، که خودِ
    // handleLabelText با پیامِ روشن ردش می‌کند.
    if (state?.current_flow === "label_edit" && state.current_step === "ask_label") {
      await handleLabelText(ctx, state);
      return;
    }
    if (state?.current_flow === "link_edit" && state.current_step === "ask_link") {
      await handleLinkText(ctx, state);
      return;
    }

    // لیستِ نام‌های گواهی، پس از «/cert». اگر متن ضربه‌ی یک دکمه‌ی
    // منو بود، routeCertList حالت را پاک می‌کند و false می‌دهد تا همان دکمه
    // کارِ خودش را بکند؛ چرایش بالای تابع نوشته شده.
    if (state?.current_flow === CERT_FLOW && state.current_step === CERT_STEP) {
      if (await routeCertList(ctx, state, resolveMenuAction)) return;
    }

    // اگر کاربر وسط یه فرآیند چندمرحله‌ای (ثبت‌نام/مشاوره/پشتیبانی) است
    // و این پیام یه دکمه‌ی منوی اصلی نیست، آن را به همون فرآیند بده.
    const action = await resolveMenuAction(ctx.env, text);
    if(await voiceText(ctx,state,action)) return;
    if (state?.current_flow && !action) {
      // دروازه‌ی شماره پیش از مسیر ثبت‌نام: هر دو قدمی به نام ask_phone
      // دارند و بدون این ترتیب، متنِ کاربر به فرم اشتباه می‌رفت.
      if (state.current_flow === GATE_FLOW) {
        // The phone gate still protects downloads. Answer questions without
        // consuming the contact request or treating typed phone numbers as FAQ.
        if (/[?؟]|اکسپرت|ژورنال|ss\s*pro|چطور|چرا|خطا|ارور/i.test(text) && !/[0-9۰-۹٠-٩]{7,}/.test(text))
          return handleFreeText(ctx,state);
        await handleGateText(ctx, state);
        return;
      }
      if (isFlowTextStep(state.current_step)) {
        await handleFlowText(ctx, state);
        return;
      }
      if (state.current_flow === "faq" && state.current_step === "ask_question") {
        await handleQuestion(ctx);
        return;
      }

      // مدیر عنوان تازه‌ی یک ویس/ویدیو را می‌نویسد.
      if (state.current_flow === "content_edit" && state.current_step === "ask_title") {
        await handleContentRenameText(ctx, state);
        return;
      }

      // مدیر متن تازه‌ی یک بخش را می‌نویسد.
      if (state.current_flow === "section_edit" && state.current_step === "ask_text") {
        await handleSectionText(ctx, state);
        return;
      }


      // انتخابِ دوره روی کیبوردِ پایین است، پس ضربه‌اش به شکلِ یک پیامِ
      // متنی می‌رسد - نه callback. هر سه دکمه اینجا شناخته می‌شوند و
      // بقیه‌ی متن‌ها مثلِ قبل به دستیار می‌رود.
      if (state.current_step === "choose_course") {
        const code = courseCodeForLabel(text);
        if (code) {
          await handleCourseChoice(ctx, code);
          return;
        }
        if (isBackToMenu(text)) {
          await clearUserState(ctx.env, ctx.from.id);
          await ctx.reply("منوی اصلی:", { reply_markup: await mainMenuKeyboard(ctx.env,ctx) });
          return;
        }
      }

      // مرحله‌هایی که منتظر ضربه‌ی دکمه‌اند (انتخاب دوره، کارتِ معرفی،
      // و تایید نهایی).
      // کاربری که به‌جای دکمه سوال می‌نویسد - «کدوم دوره بهتره؟» - قبلاً
      // هیچ جوابی نمی‌گرفت. نسخه‌ی n8n همین حالت را هم به دستیار می‌داد.
      // فرآیندش دست‌نخورده می‌ماند؛ فقط سوالش جواب داده می‌شود.
      if (["choose_course", "course_card", "confirm"].includes(state.current_step)) {
        await handleFreeText(ctx, state);
        return;
      }
    }

    switch (action) {
      case "ECON_CALENDAR":
        return sendEconCalendar(ctx);

      // یک دکمه در منوی اصلی که دو گزینه‌ی inline باز می‌کند: معرفی
      // آکادمی، و راه‌های تماس.
      case "ABOUT_US":
        return sendAboutUsMenu(ctx);

      // دو دسته‌ی سطح دوم که فقط برای کیبوردهای کش‌شده مانده‌اند.
      case "LEARN":
        return sendLearnMenu(ctx);
      case "TOOLS":
        return sendToolsMenu(ctx);

      // از اینجا به پایین، کنش‌هایی که دیگر دکمه‌ی سطح اول ندارند ولی چون
      // کیبورد تلگرام سمت کاربر کش می‌شود هنوز از راه متن می‌رسند.
      case "ABOUT":
        return sendAbout(ctx);
      case "CONTACT":
        return sendContact(ctx);
      case "SUPPORT":
        return startSupport(ctx);
      case "LIBRARY":
        return sendLibrary(ctx);
      case "FREE_COURSES":
        return sendFreeCoursesMenu(ctx);
      case "PSY_VOICES":
        return voiceHome(ctx);
      case "EXPERT":
        if (await requirePhone(ctx, "EXPERT")) await sendExpert(ctx);
        return;
      case "LIVE_TRADE":
        return sendPendingSection(ctx, "LIVE_TRADE");
      case "CONSULT":
        return startRegistrationFlow(ctx, "consultation");
      case "TRUSTED_BROKER":
        return sendTrustedBroker(ctx);
      default:
        // متن آزاد بدون فرآیند فعال. سکوت بدترین پاسخ ممکن است، پس به
        // دستیار می‌رود و اگر او هم در دسترس نبود، دست‌کم راهنمایی.
        return handleFreeText(ctx, state);
    }
  });

  // دکمه‌های گواهی پیش از مسیرِ عمومیِ دکمه‌ها: handler نوبت را به بعدی
  // نمی‌دهد، پس زنجیره‌ی طولانیِ پایین هیچ‌وقت آن‌ها را نمی‌بیند.
  bot.callbackQuery(/^CERT\|/, handleCertCallback);
  bot.callbackQuery(/^SUPACK:/, acknowledgeFollowup);
  bot.callbackQuery(/^(SUPREPLY|SUPANSWERED|SUPUSER|SUPDONE|SUPMORE):/,supportConversationCallback);

  bot.callbackQuery(/^MTIMG:[0-9]+$/, photoCallback);
  bot.callbackQuery(/^QGUIDE:[a-f0-9-]+:(watched|yes|no)$/, guideCallback);
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    if (data.startsWith("BK29|")) return handleBookPreview(ctx, data);

    if (data.startsWith("V|")) {
      try {
        if(data==="V|legacy" && isOwner(ctx) && ctx.chat?.type==="private" && ctx.from.id===ctx.chat.id){
          await ctx.answerCallbackQuery().catch(()=>{});
          return await sendPendingSection(ctx,"PSY_VOICES");
        }
        return await voiceCallback(ctx);
      } catch {
        return ctx.reply("باز کردن این بخش انجام نشد. لطفاً دوباره روی ویس‌های روانشناسی بزنید.");
      }
    }
    if (data.startsWith(VOTE_PREFIX)) {
      const [, logId, vote] = data.split("|");
      if (!/^AIV\|[1-9]\d*\|[01]$/.test(data) || ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from.id)
        return ctx.answerCallbackQuery();
      const saved = await recordVote(ctx.env, logId, ctx.from.id, vote === "1");
      // پیام کوتاه روی خود دکمه، نه یک پیام تازه: کاربر رأی داد، نه
      // اینکه گفتگوی جدیدی شروع کرد.
      await ctx.answerCallbackQuery(
        saved
          ? vote === "1"
            ? "ممنون! 🙏"
            : "ممنون از بازخوردتون. لطفاً همین‌جا بنویسید کدوم بخش هنوز حل نشده تا پیگیری کنیم."
          : "رأی جدیدی ثبت نشد."
      );
      if (!saved) return;
      // فقط ردیف رأی برداشته می‌شود تا دوباره نشود رأی داد؛ بقیه‌ی
      // دکمه‌ها (مثل «منوی اصلی») سر جایشان می‌مانند. شکستش مهم نیست -
      // رأی از قبل ذخیره شده.
      const rows = (ctx.callbackQuery.message?.reply_markup?.inline_keyboard || []).filter(
        (row) => !row.some((b) => String(b.callback_data || "").startsWith(VOTE_PREFIX))
      );
      await ctx
        .editMessageReplyMarkup({
          reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
        })
        .catch(() => {});
      return;
    }

    if (data === "MENU_MAIN") {
      await clearUserState(ctx.env, ctx.from.id);
      await ctx.answerCallbackQuery();
      await ctx.reply("منوی اصلی:", { reply_markup: await mainMenuKeyboard(ctx.env,ctx) });
      return;
    }

    if (data === "INTRO_REGISTER_ADVANCED") {
      await ctx.answerCallbackQuery();
      await startRegistrationFlow(
        ctx,
        "registration",
        "🎓 برای ثبت‌نام در مجموعه آموزشی پیشرفته، لطفاً اطلاعات زیر را ارسال بفرمایید تا همکاران ما برای شرکت در دوره با شما تماس بگیرند.",
        // فقط این ورودی انتخاب دوره را رد می‌کند؛ دکمه‌ی منوی اصلی هر سه
        // گزینه را نشان می‌دهد.
        { skipCourseChoice: true }
      );
      return;
    }

    if (data === "COURSE_PSY" || data === "COURSE_TECH" || data === "COURSE_BOTH") {
      await ctx.answerCallbackQuery();
      await handleCourseChoice(ctx, data);
      return;
    }

    if (data === "COURSE_GO") {
      await ctx.answerCallbackQuery();
      await handleCourseStart(ctx);
      return;
    }

    if (data === "COURSE_BACK") {
      await ctx.answerCallbackQuery();
      await handleCourseBack(ctx);
      return;
    }

    if (/^(LVL|EXP|TRD|GOL)\|/.test(data)) {
      await ctx.answerCallbackQuery();
      await handleChoiceButton(ctx, data);
      return;
    }

    if (data === "FLOW_BACK") {
      await ctx.answerCallbackQuery();
      await handleFlowBack(ctx);
      return;
    }

    if (data === "CONFIRM_EDIT") {
      await ctx.answerCallbackQuery();
      await handleConfirmEdit(ctx);
      return;
    }

    if (data === "EDIT_BACK") {
      await ctx.answerCallbackQuery();
      await handleEditBack(ctx);
      return;
    }

    if (data.startsWith("EDIT|")) {
      await ctx.answerCallbackQuery();
      await handleEditPick(ctx, data);
      return;
    }

    if (data === "REAL_YES" || data === "REAL_NO") {
      await ctx.answerCallbackQuery();
      await handleRealChoice(ctx, data);
      return;
    }

    if (data === "CONFIRM_YES") {
      await ctx.answerCallbackQuery();
      await handleConfirm(ctx);
      return;
    }

    if (data === "FLOW_CANCEL") {
      await ctx.answerCallbackQuery();
      await handleCancel(ctx);
      return;
    }

    if (data.startsWith("BOOK_SELECT|")) {
      await ctx.answerCallbackQuery();
      await handleBookSelect(ctx, data.split("|")[1]);
      return;
    }

    if (data === "BOOK_LIST_BACK") {
      await ctx.answerCallbackQuery();
      await handleLibraryBack(ctx);
      return;
    }

    if (data === "EXPERT_GUIDE") {
      if (!(await requirePhone(ctx, "EXPERT"))) return;
      await ctx.answerCallbackQuery();
      await sendExpertGuide(ctx);
      return;
    }

    if (data === "EXPERT_VIDEOS") {
      if (!(await requirePhone(ctx, "EXPERT"))) return;
      await ctx.answerCallbackQuery();
      await sendExpertVideos(ctx);
      return;
    }

    if (data === "EXPERT_MT4" || data === "EXPERT_MT5") {
      // دروازه اینجا هم چک می‌شود، نه فقط سر در بخش: پیام‌های قدیمیِ
      // پیش از این تغییر هنوز در چت کاربران هست و دکمه‌هایشان کار
      // می‌کند - بدون این، هر کسی با اسکرول به بالا فایل را بی‌شماره
      // می‌گرفت.
      if (!(await requirePhone(ctx, "EXPERT"))) return;
      await ctx.answerCallbackQuery();
      await handleExpertPlatform(ctx, data === "EXPERT_MT4" ? "MT4" : "MT5");
      return;
    }

    // sendBrokerVideo خودش callback را answer می‌کند.
    if (data.startsWith("BROKER_VID|")) {
      await sendBrokerVideo(ctx, data.split("|")[1]);
      return;
    }

    if (data === "MENU_FREE_INTRO") {
      await ctx.answerCallbackQuery();
      if (await requirePhone(ctx, "INTRO_COURSE")) await sendFreeIntro(ctx);
      return;
    }

    if (data === "MENU_FREE_EQ") {
      await ctx.answerCallbackQuery();
      await sendFreeEq(ctx);
      return;
    }

    // زیرمنوهای سطح دوم (آموزش‌ها / ابزارها / درباره ما). همان توابعی که
    // قبلاً دکمه‌ی مستقیم داشتند، حالا از این مسیر صدا زده می‌شوند.
    const SECTIONS = {
      SEC_FREE_COURSES: sendFreeCoursesMenu,
      SEC_LIBRARY: sendLibrary,
      SEC_PSY_VOICES: (c) => voiceHome(c),
      SEC_LIVE_TRADE: (c) => sendPendingSection(c, "LIVE_TRADE"),
      SEC_EXPERT: async (c) => {
        if (await requirePhone(c, "EXPERT")) await sendExpert(c);
      },
      SEC_BROKER: sendTrustedBroker,
      SEC_ABOUT: sendAbout,
      SEC_CONTACT: sendContact,
    };
    if (SECTIONS[data]) {
      await ctx.answerCallbackQuery();
      // مثل تقویم: اگر چیزی خطا داد کاربر نباید فقط سکوت ببیند.
      try {
        await SECTIONS[data](ctx);
      } catch (err) {
        console.error("خطای زیرمنو:", data, err && err.message);
        await ctx
          .reply("⚠️ در نمایش این بخش مشکلی پیش آمد. لطفاً دوباره امتحان کنید.")
          .catch(() => {});
      }
      return;
    }

    // دکمه‌های تزئینی ردیف صفحه‌بندی (شماره‌ی صفحه و جای خالی). فقط
    // ساعت شنی را برمی‌دارند و کار دیگری نمی‌کنند.
    if (data === "NOOP") {
      await ctx.answerCallbackQuery();
      return;
    }

    // کنترل‌های مدیر روی فهرست محتوا. هر کدام خودشان مدیر بودن را چک
    // می‌کنند، پس رسیدنِ این callback از یک پیام فورواردشده بی‌خطر است.
    // ─── ویرایشگر متن بخش‌ها ───
    if (data.startsWith("SECLIST|")) {
      await showSectionList(ctx, data.split("|")[1]);
      return;
    }
    if (data === "SECCANCEL") {
      await cancelSectionEdit(ctx);
      return;
    }
    if (data.startsWith("SEC") && data.includes("|")) {
      const [tag, key, page] = data.split("|");
      const EDITOR = {
        SECED: openSectionPanel,
        SECTXT: startSectionText,
        SECPIC: startSectionPhoto,
        SECNOPIC: removeSectionPhoto,
        SECRESET: resetSectionToDefault,
        SECPREV: previewSection,
      };
      if (EDITOR[tag]) {
        await EDITOR[tag](ctx, key, page);
        return;
      }
    }

    // ─── ویرایشگر نامِ دکمه‌ها ───
    // ─── ویرایشگر لینک‌ها ───
    if (data === "LNKLIST") {
      await showLinkList(ctx);
      return;
    }
    if (data === "LNKCANCEL") {
      await cancelLinkEdit(ctx);
      return;
    }
    if (data.startsWith("LNK") && data.includes("|")) {
      const [tag, key] = data.split("|");
      const LINK_EDITOR = {
        LNKED: openLinkPanel,
        LNKTXT: startLinkEdit,
        LNKRESET: resetLinkToDefault,
      };
      if (LINK_EDITOR[tag]) {
        await LINK_EDITOR[tag](ctx, key);
        return;
      }
    }

    if (data === "BTNROOT") {
      await showLabelRoot(ctx);
      return;
    }
    if (data.startsWith("BTNLIST|")) {
      await showLabelList(ctx, data.split("|")[1]);
      return;
    }
    if (data.startsWith("BTNGRP|")) {
      const [, id, page] = data.split("|");
      await showLabelGroup(ctx, id, page);
      return;
    }
    if (data === "BTNCANCEL") {
      await cancelLabelEdit(ctx);
      return;
    }
    if (data.startsWith("BTN") && data.includes("|")) {
      const [tag, key, page] = data.split("|");
      const LABEL_EDITOR = {
        BTNED: openLabelPanel,
        BTNTXT: startLabelEdit,
        BTNRESET: resetLabelToDefault,
      };
      if (LABEL_EDITOR[tag]) {
        await LABEL_EDITOR[tag](ctx, key, page);
        return;
      }
    }

    if (data.startsWith("ITEM|")) {
      const [, id, page] = data.split("|");
      await openItemPanel(ctx, id, page);
      return;
    }

    if (data.startsWith("HIDE|")) {
      const [, id, page] = data.split("|");
      await toggleContentHidden(ctx, id, page);
      return;
    }

    if (data.startsWith("REFILE|")) {
      const [, id, page] = data.split("|");
      await startContentRefile(ctx, id, page);
      return;
    }

    if (data.startsWith("RENAME|")) {
      const [, id, page] = data.split("|");
      await startContentRename(ctx, id, page);
      return;
    }

    if (data === "EDIT_CANCEL") {
      await cancelContentEdit(ctx);
      return;
    }

    if (data.startsWith("DEL|")) {
      const [, id, page] = data.split("|");
      await confirmContentDelete(ctx, id, page);
      return;
    }

    if (data.startsWith("DELOK|")) {
      const [, id, page] = data.split("|");
      await applyContentDelete(ctx, id, page);
      return;
    }

    if (data.startsWith("LIST|")) {
      const [, key, page] = data.split("|");
      await ctx.answerCallbackQuery();
      if (key === "PSY_VOICES" && !isOwner(ctx)) return voiceHome(ctx,true);
      await handleSectionListPage(ctx, key, Number(page) || 0);
      return;
    }

    if (data.startsWith("CONTENT|")) {
      const contentId = data.split("|")[1];
      // جلسه‌های دوره‌ی مقدماتی هم پشت همان دروازه‌اند - به همان دلیلِ
      // پیام‌های قدیمی. بقیه‌ی محتواها (کتاب‌ها، ویس‌ها، لایو تریدها)
      // آزادند.
      if (contentId.startsWith("INTRO_P") && !(await requirePhone(ctx, "INTRO_COURSE"))) {
        return;
      }
      if (contentId?.startsWith("PSY_VOICE_") && !isOwner(ctx)) return legacyVoice(ctx,contentId);
      await handleContentRequest(ctx, contentId);
      return;
    }

    // handleEconCallback خودش callback را answer می‌کند.
    // MENU_ECON_CALENDAR پیشوند ECON_ ندارد ولی دکمه‌ی بازگشتِ همه‌ی
    // نماهای تقویم است، پس صریح به همان مسیر می‌رود.
    //
    // هر خطای پیش‌بینی‌نشده اینجا گرفته می‌شود تا کاربر دست‌کم یک پیام
    // بگیرد. بدون این، bot.catch فقط در لاگ می‌نویسد و از دید کاربر دکمه
    // «هیچ کاری نمی‌کند» - سخت‌ترین حالت برای تشخیص.
    if (data.startsWith("ECON_") || data === "MENU_ECON_CALENDAR") {
      try {
        await handleEconCallback(ctx, data);
      } catch (err) {
        console.error("خطای تقویم:", data, err && err.message);
        await ctx
          .reply("⚠️ در نمایش این بخش مشکلی پیش آمد. لطفاً دوباره امتحان کنید.")
          .catch(() => {});
      }
      return;
    }

    await ctx.answerCallbackQuery();
  });

  // آخرین تور ایمنی. بدون این، هر خطای پیش‌بینی‌نشده فقط در لاگ می‌نشیند
  // و کاربر سکوت می‌بیند - که از دید او یعنی «ربات خراب است».
  bot.catch(async (err) => {
    console.error("خطای بات:", err);
    await err.ctx
      ?.reply("⚠️ مشکلی پیش آمد. لطفاً دوباره امتحان کنید یا /start بزنید.")
      .catch(() => {});
  });

  return bot;
}
