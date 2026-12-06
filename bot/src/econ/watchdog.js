import { readConfig, writeConfig, ensureConfig } from "../content/channel.js";

const PREFIX = "econ_morning_";
const MINUTE = 60_000;
const timestamps = ["calendar_requested_at", "prepared_at", "first_progress_at", "last_dispatch_at", "last_checked_at", "completed_at"];
const statuses = new Set(["pending", "prepared", "running", "complete", "expired"]);
function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date;
}
function blank(date) {
  return { date, status: "pending", ...Object.fromEntries(timestamps.map(k => [k, null])),
    last_pending: null, last_dispatch_ok: null, completion_counts:null, notified_complete:false, notified_late_start: false, notified_late_finish: false };
}
function safe(raw, date) {
  const state = blank(date);
  try {
    const value = JSON.parse(raw);
    if (value?.date !== date) return state;
    if (statuses.has(value.status)) state.status = value.status;
    for (const key of timestamps) {
      if (typeof value[key] === "string" && Number.isFinite(Date.parse(value[key]))) state[key] = new Date(value[key]).toISOString();
    }
    if (typeof value.last_pending === "number" && Number.isFinite(value.last_pending) && value.last_pending >= 0) state.last_pending = value.last_pending;
    if (typeof value.last_dispatch_ok === "boolean") state.last_dispatch_ok = value.last_dispatch_ok;
    state.notified_complete=value.notified_complete===true;
    if(value.completion_counts&&typeof value.completion_counts==='object'){
      state.completion_counts={};
      for(const field of ['sent','blocked','membership_skipped','failed']){
        const n=value.completion_counts[field];if(typeof n==='number'&&Number.isFinite(n)&&n>=0)state.completion_counts[field]=n;
      }
    }
    state.notified_late_start = value.notified_late_start === true;
    state.notified_late_finish = value.notified_late_finish === true;
  } catch { /* Missing/corrupt journal is not evidence of delivery. */ }
  return state;
}

/** Safe operational metadata only; no digest, recipient IDs or hook errors. */
export async function readMorningStatus(env, date) {
  if (!validDate(date)) throw new TypeError("Invalid morning business date");
  return safe(await readConfig(env, PREFIX + date), date);
}

/**
 * Hooks: prepare(env,now)->digest/meta (discarded); progress(env,date)->
 * {remaining:number|null,sent?:number,first_snapshot?:number};
 * dispatch(env,file,inputs?)->true|{ok:true}; notify(env,text)->boolean.
 * notify MUST enforce owner identity and current channel membership.
 * Optional dispatchCalendar:true requests ff-calendar.yml during 07:15–07:24.
 * Preparation is deferred until 07:25 or later and at least five minutes after
 * an accepted calendar dispatch; workflow acceptance is not feed completion.
 * last_dispatch_at rate-limits ATTEMPTS; last_dispatch_ok records acceptance.
 * Hooks should finish within one minute; the CAS check lease suppresses
 * overlapping cron calls. Telegram delivery itself belongs to other lanes.
 */
export async function morningWatchdog(env, now = new Date(), hooks = {}) {
  if (String(await readConfig(env, "econ_worker_sender")).toLowerCase() !== "on") return { handled: false, stopped: false, disabled: true };
  now = new Date(now);
  if (!Number.isFinite(now.getTime())) throw new TypeError("Invalid watchdog time");
  // Tehran has a fixed UTC+03:30 offset (no daylight saving).
  const local = new Date(now.getTime() + 210 * MINUTE);
  const date = local.toISOString().slice(0, 10);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (minute < 435) return { handled: false, stopped: false };
  const key = PREFIX + date;
  const raw = await readConfig(env, key);
  const state = safe(raw, date);
  const needsClosure=state.status==="complete"&&(state.notified_late_start||state.notified_late_finish||(state.completion_counts?.failed||0)>0)&&!state.notified_complete;
  if ((state.status === "complete"&&!needsClosure) || (state.status === "expired" && state.notified_late_finish)) return { handled: false, stopped: false, status: state.status };
  if (minute < 450 && state.prepared_at) return { handled: false, stopped: false, status: state.status };
  const ms = now.getTime(), iso = now.toISOString();
  if (state.last_checked_at && ms - Date.parse(state.last_checked_at) < MINUTE) return { handled: true, stopped: true, status: state.status };
  state.last_checked_at = iso;
  await ensureConfig(env);
  // Atomic reservation: concurrent cron invocations cannot both dispatch.
  const claim = await env.DB.prepare(`INSERT INTO bot_config(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE bot_config.value=?`).bind(key, JSON.stringify(state), iso, raw).run();
  if (!claim.meta?.changes) return { handled: true, stopped: true, status: state.status };
  const save = () => writeConfig(env, key, JSON.stringify(state));
  const notify = async (flag, text) => {
    if (state[flag] || typeof hooks.notify !== "function") return;
    try { if (await hooks.notify(env, text) === true) state[flag] = true; } catch { /* retry next check */ }
  };
  const closeWarning=async()=>{
    const counts=state.completion_counts;
    const failed=counts?.failed||0;
    if(!(state.notified_late_start||state.notified_late_finish||failed>0)||state.notified_complete)return;
    const details=counts?`\nارسال موفق: ${counts.sent??'نامشخص'}\nبدون عضویت تأییدشده: ${counts.membership_skipped??'نامشخص'}\nمسدود/غیرفعال: ${counts.blocked??'نامشخص'}\nناموفق نیازمند بررسی: ${failed}`:'';
    const observed=state.completed_at?new Date(Date.parse(state.completed_at)+210*MINUTE).toISOString().slice(11,16):'نامشخص';
    await notify('notified_complete',`${failed?'⚠️':'✅'} صف خلاصه اقتصادی ${date} ${failed?'پردازش شده، اما ارسال ناموفق دارد':'تکمیل شد'}.\nباقی‌مانده: 0${details}\nزمان تأیید تکمیل: ${observed} تهران`);
  };
  if(needsClosure){
    if(!state.completion_counts){try{const p=await hooks.progress(env,date);if(p?.remaining===0)state.completion_counts=Object.fromEntries(['sent','blocked','membership_skipped','failed'].filter(k=>typeof p[k]==='number'&&Number.isFinite(p[k])&&p[k]>=0).map(k=>[k,p[k]]));}catch{}}
    await closeWarning();await save();return{handled:true,stopped:true,status:'complete',date};
  }
  if (minute < 450) {
    if (hooks.dispatchCalendar === true && !state.calendar_requested_at) {
      try {
        const result = await hooks.dispatch(env, "ff-calendar.yml");
        if (result === true || result?.ok === true) state.calendar_requested_at = iso;
      } catch { /* Retry calendar request on a subsequent cron, never freeze now. */ }
      await save();
      return { handled: true, stopped: true, status: state.status, date };
    }
    const calendarReady = hooks.dispatchCalendar !== true ||
      (state.calendar_requested_at && ms - Date.parse(state.calendar_requested_at) >= 5 * MINUTE);
    if (minute >= 445 && calendarReady) {
      try {
        if (typeof hooks.prepare !== "function") throw new Error("Missing prepare hook");
        await hooks.prepare(env, now);
        state.prepared_at = iso;
        state.status = "prepared";
      } catch { /* Preparation remains retryable; never journal raw hook errors. */ }
    }
    await save();
    return { handled: true, stopped: true, status: state.status, date };
  }
  let progress;
  try { progress = await hooks.progress(env, date); } catch { /* unknown, never complete */ }
  const pending = progress?.remaining;
  const numeric = typeof pending === "number" && Number.isFinite(pending) && pending >= 0;
  const advanced = numeric && state.last_pending !== null && pending < state.last_pending;
  if (numeric) {
    if (!state.first_progress_at && ((typeof progress.sent === "number" && Number.isFinite(progress.sent) && progress.sent > 0) ||
      (typeof progress.first_snapshot === "number" && pending < progress.first_snapshot) ||
      (state.last_pending !== null && pending < state.last_pending))) state.first_progress_at = iso;
    state.last_pending = pending;
  }
  if (numeric && pending === 0) {
    state.status = "complete";
    state.completed_at = iso;
    state.completion_counts=Object.fromEntries(['sent','blocked','membership_skipped','failed'].filter(k=>typeof progress[k]==='number'&&Number.isFinite(progress[k])&&progress[k]>=0).map(k=>[k,progress[k]]));
    await closeWarning();
    await save();
    return { handled: true, stopped: true, status: state.status, date };
  }
  if (minute >= 600) {
    state.status = "expired";
    await notify("notified_late_finish", `⚠️ خلاصه اقتصادی ${date} تا پایان بازهٔ ۱۰:۰۰ تکمیل نشده یا تکمیل آن تأیید نشده است. ارسال دیرهنگام انجام نمی‌شود.`);
  } else {
    state.status = "running";
    if (minute >= 455 && (!state.first_progress_at || state.last_dispatch_ok === false)) await notify("notified_late_start", `⚠️ تا ۷:۳۵ تهران پیشرفت موفق خلاصه اقتصادی ${date} تأیید نشده است.`);
    if (minute >= 480 && numeric && pending > 0) await notify("notified_late_finish", `⚠️ خلاصه اقتصادی ${date} تا ساعت ۸ تهران تکمیل نشده است؛ ${pending} گیرنده در صف مانده‌اند.`);
    if (!advanced && (!state.last_dispatch_at || ms - Date.parse(state.last_dispatch_at) >= 10 * MINUTE)) {
      // Rate-limit attempts as well as successes: failures cannot cause a storm.
      state.last_dispatch_at = iso;
      await save();
      state.last_dispatch_ok = false;
      try {
        const result = await hooks.dispatch(env, "econ-digest.yml", { date });
        state.last_dispatch_ok = result === true || result?.ok === true;
      } catch { /* retry after ten minutes */ }
      if (!state.last_dispatch_ok) {
        if (!state.first_progress_at) state.status = "pending";
        if (minute >= 455) await notify("notified_late_start", `⚠️ راه‌اندازی ارسال خلاصه اقتصادی ${date} پذیرفته نشد؛ تلاش مجدد خودکار ادامه دارد.`);
      }
    }
  }
  await save();
  return { handled: true, stopped: true, status: state.status, date, dispatch_ok: state.last_dispatch_ok };
}
