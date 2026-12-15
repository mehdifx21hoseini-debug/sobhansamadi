		(function () {
			"use strict";

			// The Worker, not n8n directly. Both the bot and this page now read
			// the same D1 mirror, so an n8n outage no longer empties the
			// calendar — it only makes the data a little stale. Alert settings
			// live in D1 too, in the same table the bot's buttons write to.
			//
			// There used to be a fallback to the old n8n endpoint here, for the
			// window where this page was deployed but the Worker was not. It has
			// been removed, and its removal matters: n8n still answers that URL,
			// but it reads and writes its own subscription table — the one that
			// nothing sends from any more. A user who saved a setting through
			// that fallback would see it accepted and would never get the alert.
			// A visible error is the honest answer; a write into an abandoned
			// table is not.
			var API = "https://sobhansamadi.mehdifx21hoseini.workers.dev/econ/miniapp";
			var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

			// The palette is the academy's, not Telegram's; the only thing taken
			// from the client is whether the user is in light or dark mode. With
			// no stamp the stylesheet falls back to the OS preference.
			function applyScheme() {
				if (!tg || !tg.colorScheme) return;
				document.documentElement.setAttribute("data-theme", tg.colorScheme === "dark" ? "dark" : "light");
				// Match the Telegram title bar to our own ground so the app does
				// not sit in a differently coloured frame.
				if (tg.setHeaderColor) {
					var style = getComputedStyle(document.documentElement);
					try { tg.setHeaderColor(style.getPropertyValue("--bg").trim()); } catch (e) { /* older clients accept named values only */ }
				}
			}

			var state = {
				membershipVerified: false,
				// صفحه‌ی اول سشن‌هاست، نه فهرست خبر: چیزی که کاربر بیشتر
				// از همه برای آن این اپ را باز می‌کند، نباید پشت یک تب
				// باشد.
				scope: "markets",
				// بازه‌ای که کاربر آخرین بار در تب اخبار داشت. جدا از scope
				// نگه داشته می‌شود چون scope با رفتن به سشن‌ها یا تنظیمات
				// عوض می‌شود و آن‌وقت راهی نمی‌ماند بفهمیم «این هفته» بود.
				newsRange: "today",
				importance: "all",
				data: null,
				// The last load failure, kept so a tab switch can put the
				// message and its retry button back instead of a blank list.
				failure: null,
				open: {},
				// پاسخِ «توضیح این خبر» به‌ازای هر رویداد، فقط برای همین
				// نشست. باز و بسته کردنِ ردیف نباید تماسِ تازه بسازد.
				explain: {},
				saving: false,
				refreshing: false,
				selectedDay: null,
				query: ""
			};

			// ---------- Jalali ----------
			function div(a, b) { return Math.floor(a / b); }

			function toJalali(gy, gm, gd) {
				var gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
				var jy = (gy <= 1600) ? 0 : 979;
				gy -= (gy <= 1600) ? 621 : 1600;
				var gy2 = (gm > 2) ? (gy + 1) : gy;
				var days = (365 * gy) + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) - 80 + gd + gdm[gm - 1];
				jy += 33 * div(days, 12053);
				days %= 12053;
				jy += 4 * div(days, 1461);
				days %= 1461;
				if (days > 365) { jy += div(days - 1, 365); days = (days - 1) % 365; }
				var jm, jd;
				if (days < 186) { jm = 1 + div(days, 31); jd = 1 + (days % 31); }
				else { jm = 7 + div(days - 186, 30); jd = 1 + ((days - 186) % 30); }
				return [jy, jm, jd];
			}

			// تبدیل جلالی به میلادی. مصرف‌کننده‌اش - شبکه‌ی ماه - برداشته
			// شده، ولی خودِ تابع می‌ماند: جفتِ toJalali است، برای هر روزِ
			// ۲۰۲۴ تا ۲۰۲۸ رفت‌وبرگشت تست شده، و اولین چیزی است که هر
			// نمای تقویمیِ بعدی لازمش دارد. حذفش صرفه‌جویی نیست، دور
			// ریختنِ کاری است که یک‌بار درست انجام شده.
			function toGregorian(jy, jm, jd) {
				var gy = (jy <= 979) ? 621 : 1600;
				jy -= (jy <= 979) ? 0 : 979;
				var days = (365 * jy) + (div(jy, 33) * 8) + div((jy % 33) + 3, 4) + 78 + jd +
					((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
				gy += 400 * div(days, 146097);
				days %= 146097;
				if (days > 36524) {
					gy += 100 * div(--days, 36524);
					days %= 36524;
					if (days >= 365) days++;
				}
				gy += 4 * div(days, 1461);
				days %= 1461;
				if (days > 365) { gy += div(days - 1, 365); days = (days - 1) % 365; }
				var gd = days + 1;
				var leap = (gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0);
				var lengths = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
				var gm;
				for (gm = 0; gm < 13; gm++) {
					if (gd <= lengths[gm]) break;
					gd -= lengths[gm];
				}
				return [gy, gm, gd];
			}

			function isoOf(gy, gm, gd) {
				return gy + "-" + (gm < 10 ? "0" : "") + gm + "-" + (gd < 10 ? "0" : "") + gd;
			}

			var MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
				"مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
			var WEEKDAYS = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه", "شنبه"];

			function fa(n) {
				return String(n).replace(/[0-9]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; });
			}

			function jalaliLabel(dateStr) {
				var p = dateStr.split("-").map(Number);
				var j = toJalali(p[0], p[1], p[2]);
				var wd = WEEKDAYS[new Date(p[0], p[1] - 1, p[2]).getDay()];
				return wd + " " + fa(j[2]) + " " + MONTHS[j[1] - 1];
			}

			var GREG_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
				"Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

			// همان روز، به میلادی. کنارِ شمسی می‌نشیند چون منبعِ خودِ این
			// داده‌ها میلادی است و کاربری که می‌خواهد خبر را جای دیگری
			// دنبال کند نباید خودش تبدیل کند.
			function gregorianLabel(dateStr) {
				var p = dateStr.split("-").map(Number);
				return p[2] + " " + GREG_MONTHS[p[1] - 1] + " " + p[0];
			}

			function relDay(dateStr) {
				var today = state.data ? state.data.today : new Date().toISOString().slice(0, 10);
				var a = new Date(today + "T00:00:00");
				var b = new Date(dateStr + "T00:00:00");
				var diff = Math.round((b - a) / 86400000);
				if (diff === 0) return "امروز";
				if (diff === 1) return "فردا";
				if (diff < 0) return "";
				return fa(diff) + " روز دیگر";
			}

			// ---------- helpers ----------
			function el(tag, cls, text) {
				var n = document.createElement(tag);
				if (cls) n.className = cls;
				if (text !== undefined && text !== null) n.textContent = text;
				return n;
			}

			function haptic(kind) {
				try {
					if (tg && tg.HapticFeedback) {
						if (kind === "select") tg.HapticFeedback.selectionChanged();
						else tg.HapticFeedback.impactOccurred("light");
					}
				} catch (e) { /* haptics are a nicety, never a failure */ }
			}

			// Persian text arrives with both Arabic and Persian forms of the same
			// letters, plus zero-width joiners, so a raw indexOf misses obvious
			// matches. Fold them before comparing.
			function normalize(s) {
				return String(s || "")
					// Arabic forms of Persian letters: a phone keyboard may emit
					// either, and the stored data mixes both.
					.replace(/[يىﻱﻲ]/g, "ی")
					.replace(/[كﻙﻚ]/g, "ک")
					.replace(/[أإآٱ]/g, "ا")
					.replace(/ة/g, "ه")
					.replace(/ـ/g, "")
					.replace(/[ً-ْ]/g, "")
					// Compound words are written with a zero-width joiner but
					// typed with a space, or with neither. Dropping every
					// separator makes all three spellings compare equal:
					// "مصرف‌کننده", "مصرف کننده" and "مصرفکننده".
					.replace(/[\s​-‏‪-‮]/g, "")
					.toLowerCase();
			}

			function matchesQuery(e) {
				if (!state.query) return true;
				var q = normalize(state.query);
				if (!q) return true;
				return normalize(e.title).indexOf(q) !== -1 ||
					normalize(e.short).indexOf(q) !== -1 ||
					normalize(e.en).indexOf(q) !== -1;
			}

			function visibleEvents() {
				if (!state.data) return [];
				var today = state.data.today;

				// A search is about finding one indicator, not about the tab the
				// reader happens to be on, so it looks across everything loaded.
				if (state.query) {
					return state.data.events.filter(function (e) {
						if (state.importance === "high" && e.importance !== "high") return false;
						if (state.importance === "medium" && e.importance === "low") return false;
						return matchesQuery(e);
					});
				}
				// The payload now reaches 45 days out for the month grid, so the
				// week tab has to cap its own range rather than show everything.
				var weekEnd = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
				return state.data.events.filter(function (e) {
					if (state.scope === "today" && e.date !== today) return false;
					if (state.scope === "week" && e.date > weekEnd) return false;
					if (state.importance === "high" && e.importance !== "high") return false;
					if (state.importance === "medium" && e.importance === "low") return false;
					return true;
				});
			}

			// ---------- rendering ----------
			function todaysEvents() {
				if (!state.data) return [];
				var today = state.data.today;
				return state.data.events.filter(function (e) { return e.date === today; });
			}

			// خطِ زنده‌ی بنر.
			//
			// زیرنویسِ بنر هر روز یک جمله‌ی ثابت بود. این تابع جایش را با
			// وضعیتِ همین لحظه می‌گیرد: چند خبر برای امروز مانده، و
			// نزدیک‌ترینشان کِی است.
			//
			// اگر چیزی برای گفتن نباشد - داده نیامده، یا روز تمام شده -
			// زیرنویسِ ثابت برمی‌گردد. یعنی بنر هیچ‌وقت خالی نمی‌ماند، و
			// خطِ زنده فقط وقتی هست که واقعاً زنده باشد.
			//
			// از هر سه تب دیده می‌شود، پس مثلِ ساعتِ بنر بیرونِ گیتِ تب است.
			function renderBrandLive() {
				var sub = document.getElementById("brandSub");
				var live = document.getElementById("brandLive");
				if (!sub || !live) return;

				var quiet = function () { live.hidden = true; sub.hidden = false; };
				if (!state.data) return quiet();

				var now = Date.now();
				var todays = todaysEvents();
				var ahead = todays.filter(function (e) {
					return e.at && new Date(e.at).getTime() > now;
				});
				if (!todays.length) return quiet();

				live.textContent = "";
				live.appendChild(el("span", "hb-dot"));
				live.appendChild(el("b", null, fa(todays.length) + " رویداد امروز"));

				// «بعدی» فقط وقتی معنی دارد که واقعاً بعدی‌ای مانده باشد.
				// آخرِ روز که همه منتشر شده‌اند، همان شمارش تنها می‌ماند.
				if (ahead.length) {
					var nx = ahead[0];
					live.appendChild(el("span", "hb-sep", "·"));
					var t = nx.time_tehran ? fa(nx.time_tehran.replace("+1", "")) : "";
					// نامِ کوتاه، نه e.en - آن نامِ خامِ منبع است و گاهی صد
					// کاراکتر، که این خط را سه خط می‌کرد.
					live.appendChild(el("span", "hb-rest",
						"بعدی " + (t ? t + " " : "") + (nx.short || nx.title || "")));
				}
				live.hidden = false;
				sub.hidden = true;
			}

			function renderHero() {
				var d = state.data;
				var todays = todaysEvents();
				var highs = todays.filter(function (e) { return e.importance === "high"; }).length;
				var sub;

				if (todays.length === 0) {
					// Weekends and US bank holidays have no releases at all. Say
					// that plainly and point at the next one, instead of leaving
					// the screen looking like it failed to load.
					var next = d.events.length > 0 ? d.events[0] : null;
					sub = "امروز خبری برای دلار نیست";
					// نامِ کوتاه، نه کامل.
					//
					// e.en همان enFull سرور است و نامِ خامِ منبع را می‌دهد -
					// گاهی صد کاراکتر: «GDP (Third Estimate), Industries,
					// Corporate Profits, State GDP, and State Personal
					// Income, 2nd Quarter 2026; State PCE, 2025». این یک
					// خطِ خلاصه است و آن نام سه خطش می‌کرد. e.short از
					// سرور می‌آید و از پیش روی ۴۰ کاراکتر بریده شده؛ نامِ
					// کامل سرِ جایش هست و با باز کردنِ خودِ خبر دیده می‌شود.
					if (next) sub += " — بعدی " + relDay(next.date) + "، " + (next.short || next.title || "");
				} else {
					// بدون خطاب. نامِ نمایشیِ تلگرام هرچیزی می‌تواند باشد - نام
					// یک کانال، یک اکانت کاری، یا رشته‌ای از ایموجی - و
					// «… عزیز» چسبیده به آن، جمله‌ای می‌ساخت که گاهی بی‌معنی
					// بود. تازه فرض می‌کرد خواننده دانشجوی ماست، که همیشه
					// درست نیست: این اپ را هرکسی می‌تواند باز کند.
					sub = "امروز " + fa(todays.length) + " رویداد برای دلار ثبت شده.";
				}
				document.getElementById("heroSub").textContent = sub;

				var pill = document.getElementById("riskPill");
				var txt = document.getElementById("riskText");
				var cls = "risk-pill ";
				if (highs === 0) { cls += "risk-low"; txt.textContent = todays.length === 0 ? "بدون خبر" : "نوسان کم"; }
				else if (highs <= 2) { cls += "risk-medium"; txt.textContent = "نوسان متوسط"; }
				else { cls += "risk-high"; txt.textContent = "نوسان بالا"; }
				pill.className = cls;
				pill.hidden = false;
			}

			// سه بخش: سشن‌ها، اخبار، تنظیمات.
			//
			// «امروز» و «این هفته» دو بخشِ جدا نیستند - دو بازه‌ی یک بخش‌اند
			// و با زیرکلیدِ داخلِ اخبار عوض می‌شوند. مقدارِ scope همان
			// "today"/"week" می‌ماند چون ده جای دیگر روی همین دو مقدار
			// حساب می‌کنند؛ چیزی که عوض شده جای دیده‌شدنشان است، نه
			// معنایشان.
			function isNewsScope(scope) {
				return scope === "today" || scope === "week";
			}

			function setScope(scope) {
				// Arriving at the markets tab is what earns the entrance
				// animation. The per-second redraws must not replay it.
				if (scope === "markets" && state.scope !== "markets") marketsEntering = true;
				// عوض شدنِ تب فهرستِ منطقه را می‌بندد. شرطِ «واقعاً عوض
				// شده» لازم است: setScope بعدِ هر رندر هم صدا زده می‌شود و
				// بدونِ این شرط، فهرستِ بازِ زیرِ دستِ کاربر بسته می‌شد.
				if (state.scope !== scope) closeZoneSheet();
				state.scope = scope;

				var news = isNewsScope(scope);
				if (news) state.newsRange = scope;
				document.getElementById("tabMarkets").setAttribute("aria-selected", scope === "markets" ? "true" : "false");
				document.getElementById("tabNews").setAttribute("aria-selected", news ? "true" : "false");
				document.getElementById("tabSettings").setAttribute("aria-selected", scope === "settings" ? "true" : "false");

				document.getElementById("newsRange").hidden = !news;
				var ranges = document.querySelectorAll("#newsRange button");
				for (var i = 0; i < ranges.length; i++) {
					ranges[i].setAttribute("aria-pressed", ranges[i].getAttribute("data-range") === scope ? "true" : "false");
				}

				// جست‌وجو و فیلترِ اهمیت لحظه‌ای‌اند: موقع نگاه کردن به اخبار
				// عوض می‌شوند و بعد رها. پس کنارِ خودِ اخبار می‌مانند.
				document.querySelector(".search-row").hidden = !news;
				document.querySelector(".chips").hidden = !news;
				document.getElementById("aiCard").hidden = !news || !state.data;

				// ارز و هشدار ترجیح‌اند، نه فیلترِ نما: یک‌بار تنظیم می‌شوند و
				// هم روی این صفحه اثر دارند هم روی پیامی که ربات می‌فرستد.
				// جایشان تنظیمات است.
				var settings = scope === "settings";
				var sub = state.data && state.data.subscription;
				document.getElementById("alertsCard").hidden = !settings || !sub;
				document.getElementById("currencyCard").hidden = !settings || !sub;
				// منطقه‌ی زمانی به اشتراک ربط ندارد - حتی کسی که هشدار
				// نگرفته هم ساعتِ بالای صفحه را می‌بیند و باید بتواند
				// عوضش کند.
				document.getElementById("zoneCard").hidden = !settings;

				// فهرست رویدادها در تنظیمات چیزی برای گفتن ندارد.
				document.getElementById("list").hidden = settings;
				if (!news) document.getElementById("nextCard").hidden = true;
			}

			// Remembering the tab is a convenience, so every failure mode here is
			// silent — private mode, blocked storage, a throwing accessor.
			var SCOPE_KEY = "econAppScope";

			function readStoredScope() {
				try {
					var v = localStorage.getItem(SCOPE_KEY);
					// «month» عمداً اینجا نیست. کاربری که آخرین‌بار روی تب ماه
					// بوده، مقدارش هنوز در حافظه‌ی مرورگرش هست؛ بدون این
					// حذف، setScope روی تبی می‌نشست که دیگر وجود ندارد و
					// صفحه بدون هیچ تبِ فعالی بالا می‌آمد.
					return (v === "today" || v === "week" || v === "markets" || v === "settings") ? v : null;
				} catch (e) { return null; }
			}

			function storeScope(scope) {
				try { localStorage.setItem(SCOPE_KEY, scope); } catch (e) { /* not important enough to surface */ }
			}

			var countdownTimer = null;
			// After the release minute the card holds a live «در حال انتشار»
			// state for up to this long, refreshing the data once a minute
			// until the actual lands and the card moves to the next event.
			var RELEASE_HOLD_MS = 15 * 60000;
			var releaseReloadAt = 0;

			function renderNext() {
				var card = document.getElementById("nextCard");
				var now = Date.now();
				// An event stays "next" through its own release window (until
				// the actual arrives) so the card can show it going out.
				var upcoming = state.data.events.filter(function (e) {
					if (!e.at || e.importance === "low") return false;
					var t = new Date(e.at).getTime();
					return t > now || (!e.actual && t > now - RELEASE_HOLD_MS);
				});
				if (upcoming.length === 0) { card.hidden = true; card.classList.remove("is-releasing"); return; }

				var next = upcoming[0];
				document.getElementById("nextName").textContent = next.en || next.title;
				card.hidden = false;

				function tick() {
					var v = document.getElementById("nextValue");
					var u = document.getElementById("nextUnit");
					var secs = Math.floor((new Date(next.at).getTime() - Date.now()) / 1000);
					if (secs <= 0) {
						if (secs < -RELEASE_HOLD_MS / 1000) {
							// The hold expired without an actual: give up on this
							// event and let the filter pick the next one.
							card.classList.remove("is-releasing");
							renderNext();
							return;
						}
						card.classList.add("is-releasing");
						v.textContent = "در حال انتشار";
						u.textContent = "منتظر عدد واقعی…";
						if (Date.now() - releaseReloadAt > 60000) {
							releaseReloadAt = Date.now();
							load();
						}
						return;
					}
					card.classList.remove("is-releasing");
					if (secs < 3600) {
						// The last hour counts down live, to the second.
						var s = secs % 60;
						v.textContent = fa(Math.floor(secs / 60)) + ":" + fa(s < 10 ? "0" + s : s);
						u.textContent = "دقیقه مانده";
					} else if (secs < 86400) {
						var h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60;
						v.textContent = fa(h) + ":" + fa(m < 10 ? "0" + m : m);
						u.textContent = "ساعت مانده";
					} else {
						v.textContent = fa(Math.round(secs / 86400));
						u.textContent = "روز مانده";
					}
				}
				tick();
				if (countdownTimer) clearInterval(countdownTimer);
				countdownTimer = setInterval(tick, 1000);
			}

			// Past releases as a small bar chart: how this indicator has actually
			// been behaving, not just its last print. Bars are coloured by
			// whether each release beat its own forecast. Returns null when
			// there is no history, so nothing empty is ever drawn.
			function historyChart(e) {
				var rows = (e.history || []).filter(function (h) { return typeof h.value === "number"; });
				if (rows.length < 2) return null;

				var ordered = rows.slice().reverse(); // oldest first, reads left to right
				var values = ordered.map(function (h) { return h.value; });
				var max = Math.max.apply(null, values);
				var min = Math.min.apply(null, values);
				// Scale across the series' own range, not from zero. Claims run
				// around 206K-211K: measured from zero every bar would clamp to
				// full height and the chart would say nothing.
				var flat = max === min;
				var span = flat ? 1 : (max - min);

				var wrap = el("div", "hist");
				wrap.appendChild(el("div", "hist-title", "۵ انتشار اخیر"));

				var bars = el("div", "hist-bars");
				ordered.forEach(function (h) {
					var col = el("div", "hist-col");
					var bar = el("div", "hist-bar " +
						(h.beat > 0 ? "hist-up" : h.beat < 0 ? "hist-down" : "hist-flat"));
					var pct = flat ? 55 : Math.round(((h.value - min) / span) * 72) + 18;
					bar.style.height = Math.max(10, Math.min(100, pct)) + "%";
					bar.title = h.actual + (h.forecast ? " (پیش‌بینی " + h.forecast + ")" : "");
					col.appendChild(bar);
					col.appendChild(el("span", "hist-val", fa(h.actual)));
					col.appendChild(el("span", "hist-date", fa(h.date.slice(5).replace("-", "/"))));
					bars.appendChild(col);
				});
				wrap.appendChild(bars);
				wrap.appendChild(el("div", "hist-legend", "سبز: بالاتر از پیش‌بینی · قرمز: پایین‌تر"));
				return wrap;
			}

			// عددِ خام از رشته‌ی فید، برای حساب کردن سورپرایز. واحدها («%»،
			// «K»، «M») و کاماها کنار گذاشته می‌شوند و علامت منفی می‌ماند.
			function numOf(v) {
				var n = parseFloat(String(v == null ? "" : v).replace(/,/g, "").replace(/[^0-9.\-]/g, ""));
				return isNaN(n) ? null : n;
			}

			function unitOf(v) {
				var m = String(v == null ? "" : v).match(/[%KMBTkmbt]+\s*$/);
				return m ? m[0].trim() : "";
			}

			/**
			 * فاصله‌ی عدد واقعی از پیش‌بینی - همان چیزی که بازار را تکان
			 * می‌دهد و کارت قبلی هرگز نشانش نمی‌داد.
			 *
			 * ترتیب کلمه‌ها عمدی است: اول عدد، بعد جهت. رشته‌ای که با فلش
			 * شروع شود در راست‌به‌چپ برعکس خوانده می‌شود - «▲ ۰.۱% از
			 * پیش‌بینی» به چشم «از پیش‌بینی ۰.۱% ▲» می‌رسد.
			 */
			function surpriseOf(e) {
				var a = numOf(e.actual), f = numOf(e.forecast);
				if (a === null || f === null) return null;
				var d = a - f;
				// به همان دقتی که خودِ فید نوشته گرد می‌شود، وگرنه
				// ۰.۴ منهای ۰.۳ به‌صورت ۰.۱۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۳ چاپ می‌شد.
				var dec = ((String(e.forecast).replace(/[^0-9.]/g, "").split(".")[1]) || "").length;
				if (Math.abs(d) < Math.pow(10, -(dec + 1))) return { dir: "flat", text: "مطابق پیش‌بینی" };
				// جهتِ «خوب برای دلار» را سرور در e.read گفته - جایی که
				// برچسبِ شاخص می‌داند معکوس است یا نه. اینجا فقط بزرگی و
				// بالا/پایین بودن گفته می‌شود.
				return {
					dir: d > 0 ? "up" : "down",
					text: fa(Math.abs(d).toFixed(dec)) + unitOf(e.forecast) + (d > 0 ? " بالاتر" : " پایین‌تر")
				};
			}

			// نشانِ ارزِ رویداد.
			//
			// ingest فقط USD و All را می‌پذیرد. آن دومی - جکسون‌هول و
			// نشست‌های G7/G20 - هر جفت‌ارز دلاری را تکان می‌دهد ولی خبرِ
			// آمریکا نیست، پس پرچم آمریکا رویش دروغ است و نشانِ جهانی
			// می‌گیرد.
			//
			// ارزِ خالی یعنی ردیفی که پیش از افزوده شدن ستونِ ارز ذخیره
			// شده. دلاری فرض می‌شود، که برای عملاً همه‌شان درست است و با
			// اولین همگام‌سازیِ ساعتی خودش اصلاح می‌شود.
			var FLAG_BY_CCY = {
				USD: "us", GBP: "gb", JPY: "jp", AUD: "au",
				// چهار پرچمی که تا امروز جا مانده بودند و ردیفشان کره‌ی
				// خاکستریِ «رویداد جهانی» می‌گرفت - که برای یورو و کانادا
				// و نیوزیلند و سوئیس غلط بود، نه فقط بی‌جزئیات.
				EUR: "eu", CAD: "ca", NZD: "nz", CHF: "ch"
			};

			// رنگِ شاخصِ هر پرچم. از خودِ پرچم برداشته شده - قرمزِ پرچم
			// ژاپن، آبیِ پرچم اتحادیه، و همین‌طور بقیه - تا کارت واقعاً
			// «هم‌رنگِ پرچمش» باشد و نه یک رنگِ دلخواه.
			//
			// فقط برای لبه و ته‌رنگ به کار می‌رود، نه برای متن: چند تایشان
			// روی زمینه‌ی روشن کنتراستِ کافی ندارند.
			var FLAG_TINT = {
				USD: "#3c3b6e", EUR: "#003399", GBP: "#c8102e", JPY: "#bc002d",
				AUD: "#00008b", CAD: "#d52b1e", NZD: "#00247d", CHF: "#d52b1e"
			};

			function svgNode(viewBox) {
				var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
				svg.setAttribute("viewBox", viewBox);
				svg.setAttribute("aria-hidden", "true");
				return svg;
			}

			function flagChip(e) {
				var ccy = String(e.currency || "USD").toUpperCase();
				var id = FLAG_BY_CCY[ccy];

				if (!id) {
					// نشانِ جهانی: یک کره‌ی ساده، نه یک پرچم. عمداً با همان
					// قابِ چیپ می‌آید تا ریل هم‌تراز بماند.
					var g = el("span", "event-flag is-global");
					var s = svgNode("0 0 24 24");
					s.setAttribute("fill", "none");
					s.setAttribute("stroke", "currentColor");
					s.setAttribute("stroke-width", "1.7");
					var paths = ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
					             "M3 12h18", "M12 3c2.6 2.4 2.6 15.6 0 18",
					             "M12 3c-2.6 2.4-2.6 15.6 0 18"];
					for (var i = 0; i < paths.length; i++) {
						var pth = document.createElementNS("http://www.w3.org/2000/svg", "path");
						pth.setAttribute("d", paths[i]);
						s.appendChild(pth);
					}
					g.appendChild(s);
					g.title = "رویداد جهانی — مختص یک کشور نیست";
					return g;
				}

				var box = el("span", "event-flag");
				var svg = svgNode("0 0 512 512");
				var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
				use.setAttribute("href", "#fi-" + id);
				svg.appendChild(use);
				box.appendChild(svg);
				return box;
			}

			function eventNode(e) {
				var node = el("button", "event imp-" + (e.importance || "low"));
				node.type = "button";
				if (e.at && new Date(e.at).getTime() < Date.now()) node.className += " is-past";
				if (state.open[e.event_id]) node.className += " is-open";

				// ریلِ ارز: پرچم بالا، ساعت زیرش، روی یک ستونِ با عرضِ ثابت.
				var rail = el("div", "event-rail");
				var fl = flagChip(e);
				if (fl) rail.appendChild(fl);
				var time = el("div", "event-time");
				time.appendChild(document.createTextNode(fa((e.time_tehran || "—").replace("+1", ""))));
				if ((e.time_tehran || "").indexOf("+1") !== -1) {
					time.appendChild(el("span", "plus", "فردا"));
				}
				rail.appendChild(time);
				node.appendChild(rail);

				var nm = el("div", "event-nm");
				// نام انگلیسی همان تیتر می‌ماند؛ ترجمه‌ی فارسی که تا امروز
				// فقط با باز کردن ردیف دیده می‌شد، یک خط ریز زیرش آمد.
				nm.appendChild(el("div", "event-title-en", e.en || e.title || e.short || ""));
				if (e.title && e.title !== (e.en || "")) {
					nm.appendChild(el("div", "event-fa", e.title));
				}
				node.appendChild(nm);

				var s = surpriseOf(e);
				if (e.actual) {
					var vals = el("div", "vals");
					// رنگِ عدد از قضاوتِ سرور می‌آید (e.read) نه از بالا/پایین
					// بودنِ خام: برای شاخص‌های معکوس مثل نرخ بیکاری، «بالاتر»
					// یعنی بدتر.
					var tone = e.read ? (e.read.good ? " is-up" : " is-down") : "";
					vals.appendChild(el("span", "val-big" + tone, fa(e.actual)));
					vals.appendChild(el("span", "val-k", "واقعی"));

					if (s) {
						var sTone = s.dir === "flat" ? "is-flat" : (e.read ? (e.read.good ? "is-up" : "is-down") : "is-flat");
						vals.appendChild(el("div", "surprise " + sTone, s.text));
					}

					if (e.forecast) {
						var sm = el("span", "val-small");
						sm.appendChild(el("b", null, fa(e.forecast)));
						sm.appendChild(el("span", null, "پیش‌بینی"));
						vals.appendChild(sm);
					}
					nm.appendChild(vals);
				} else if (e.forecast || e.previous) {
					var pend = el("div", "pending");
					pend.appendChild(el("span", "k", "پیش‌بینی"));
					pend.appendChild(el("b", null, fa(e.forecast || "—")));
					pend.appendChild(el("span", "k", "· قبلی"));
					pend.appendChild(el("b", null, fa(e.previous || "—")));
					nm.appendChild(pend);
				}

				var detail = el("div", "event-detail");
				if (e.read) {
					detail.appendChild(el("div", "read " + (e.read.good ? "read-good" : "read-bad"),
						(e.read.higher ? "▲ بالاتر از پیش‌بینی — " : "▼ پایین‌تر از پیش‌بینی — ") +
						(e.read.good ? "معمولاً مثبت برای دلار" : "معمولاً منفی برای دلار")));
				} else if (e.direction) {
					// «تأثیر معمول» - همان چیزی که فارکس‌فکتوری Usual Effect
					// می‌نامد. تا امروز سرور این ستون را می‌فرستاد و اپ فقط
					// وقتی نشانش می‌داد که عدد منتشر شده باشد (داخلِ e.read)،
					// یعنی دقیقاً وقتی دیگر لازم نبود.
					//
					// پیش از انتشار همان چیزی است که کاربر می‌خواهد بداند:
					// اگر عدد بالاتر درآمد، خوب است یا بد؟
					var ccy = String(e.currency || "USD").toUpperCase();
					var up = e.direction !== "inverse";
					detail.appendChild(el("div", "usual",
						"معمولاً عددِ " + (up ? "بالاتر" : "پایین‌تر") +
						" از پیش‌بینی برای " + ccy + " مثبت است"));
				}

				// «قبلی» که منبع بازنگری‌اش کرده.
				//
				// این هم از قبل می‌آمد و هیچ‌جا نوشته نمی‌شد. بازنگریِ عددِ
				// ماه پیش خودش خبر است: «۰٫۸٪ (بازنگری‌شده از ۱٫۱٪)» یعنی
				// تصویرِ قبلی خوش‌بینانه بوده، و بدونِ آن، فقط یک عددِ تازه
				// دیده می‌شود.
				if (e.previous_before && e.previous_before !== e.previous) {
					detail.appendChild(el("div", "revised",
						"قبلی از " + fa(e.previous_before) + " به " + fa(e.previous || "—") + " بازنگری شد"));
				}
				var chart = historyChart(e);
				if (chart) detail.appendChild(chart);
				var meta = el("div", "event-meta");
				meta.appendChild(el("span", null, "قبلی: " + fa(e.previous || "—")));
				meta.appendChild(el("span", null, "پیش‌بینی: " + fa(e.forecast || "—")));
				detail.appendChild(meta);
				detail.appendChild(el("div", null, "اهمیت: " +
					(e.importance === "high" ? "خیلی مهم" : e.importance === "medium" ? "مهم" : "کم‌اهمیت")));
				if (e.source) detail.appendChild(el("div", null, "منبع: " + e.source));

				// ── توضیحِ همین خبر ───────────────────────────────────
				//
				// تا امروز فقط یک تحلیلِ کلی برای کلِ روز بود، ته تبِ
				// اخبار - متنی که همه‌ی خبرها را با هم توضیح می‌داد، از
				// جمله آن‌هایی که کاربر اصلاً بازشان نکرده بود.
				//
				// سرور از قبل شاخه‌ی تک‌خبری را دارد و دو مهار روی آن
				// گذاشته: کشِ پاسخ به شناسه‌ی رویداد و منتشرشدنِ عددش بسته
				// است، پس هر خبر حداکثر دو بار از مدل پرسیده می‌شود نه
				// به‌ازای هر کاربر؛ و شناسه باید در فهرستِ همان کاربر باشد.
				var exWrap = el("div", "ex");
				var exBtn = el("button", "ex-btn");
				exBtn.type = "button";
				exBtn.appendChild(el("span", "ex-i", "🤖"));
				exBtn.appendChild(el("span", null, "توضیح این خبر"));
				var exBody = el("div", "ex-body");
				exBody.hidden = true;

				exBtn.addEventListener("click", function (ev) {
					// بدونِ این، خودِ ردیف - که یک <button> است - بسته
					// می‌شود و پاسخ همان لحظه از چشم پنهان می‌ماند.
					ev.stopPropagation();

					// یک بار پرسیده، همیشه نشان داده: باز و بسته کردنِ
					// ردیف نباید تماسِ تازه بسازد.
					if (state.explain[e.event_id]) {
						exBody.hidden = !exBody.hidden;
						return;
					}
					if (exBtn.disabled) return;
					exBtn.disabled = true;
					exBtn.classList.add("is-busy");
					var label = exBtn.lastChild;
					label.textContent = "در حال نوشتن…";

					call({ action: "explain", event_id: e.event_id })
						.then(function (body) {
							exBody.hidden = false;
							if (body && body.available && body.answer) {
								state.explain[e.event_id] = body.answer;
								exBody.className = "ex-body";
								exBody.textContent = body.answer;
								label.textContent = "پنهان کردن توضیح";
							} else {
								exBody.className = "ex-body is-empty";
								exBody.textContent = "توضیح این خبر فعلاً در دسترس نیست.";
								label.textContent = "تلاش دوباره";
							}
						})
						.catch(function () {
							exBody.hidden = false;
							exBody.className = "ex-body is-empty";
							exBody.textContent = "دریافت توضیح ناموفق بود.";
							label.textContent = "تلاش دوباره";
						})
						.finally(function () {
							exBtn.disabled = false;
							exBtn.classList.remove("is-busy");
						});
				});

				// پاسخی که در همین نشست گرفته شده، با باز شدنِ دوباره‌ی
				// ردیف سرِ جایش است.
				if (state.explain[e.event_id]) {
					exBody.hidden = false;
					exBody.textContent = state.explain[e.event_id];
					exBtn.lastChild.textContent = "پنهان کردن توضیح";
				}

				exWrap.appendChild(exBtn);
				exWrap.appendChild(exBody);
				detail.appendChild(exWrap);
				node.appendChild(detail);

				node.addEventListener("click", function () {
					state.open[e.event_id] = !state.open[e.event_id];
					node.classList.toggle("is-open");
					haptic("select");
				});
				return node;
			}

			// Walks an ordered slice of events and appends them to `list`,
			// wrapping every run that shares one date and one release minute
			// in a cluster tray. Untimed events never cluster.
			function appendClustered(list, evts) {
				var run = [];
				function flush() {
					if (run.length === 0) return;
					if (run.length === 1) {
						list.appendChild(eventNode(run[0]));
					} else {
						var box = el("div", "cluster");
						var head = el("div", "cluster-head");
						head.appendChild(el("b", null, fa((run[0].time_tehran || "").replace("+1", ""))));
						if ((run[0].time_tehran || "").indexOf("+1") !== -1) {
							head.appendChild(el("span", null, "فردا"));
						}
						head.appendChild(el("span", null, fa(run.length) + " رویداد هم‌زمان"));
						box.appendChild(head);
						run.forEach(function (e) { box.appendChild(eventNode(e)); });
						list.appendChild(box);
					}
					run = [];
				}
				evts.forEach(function (e) {
					if (!e.time_tehran) { flush(); list.appendChild(eventNode(e)); return; }
					if (run.length && (run[0].date !== e.date || run[0].time_tehran !== e.time_tehran)) flush();
					run.push(e);
				});
				flush();
			}

			// ---------- forex sessions ----------
			// Every zone calculation goes through the platform's own tz database
			// rather than hand-written DST rules, so New York moving a week
			// before London each March is handled for free — and so is any
			// future rule change, without shipping a new version of this page.
			var TEHRAN = "Asia/Tehran";

			// Hours are local to each zone. openMin/closeMin default to 0; NYSE
			// is the only one that needs them, since it rings in at 09:30.
			var SESSIONS = [
				{ key: "sydney", name: "سیدنی", flag: "au", zone: "Australia/Sydney", open: 7, close: 16 },
				{ key: "tokyo", name: "توکیو", flag: "jp", zone: "Asia/Tokyo", open: 9, close: 18 },
				{ key: "london", name: "لندن", flag: "gb", zone: "Europe/London", open: 8, close: 17 },
				{ key: "newyork", name: "نیویورک", flag: "us", zone: "America/New_York", open: 8, close: 17 },
				// The stock exchange, not the forex session: a narrower window
				// inside it, and where the equity open drives the dollar.
				{ key: "nyse", name: "بورس نیویورک", sub: "NYSE", flag: "us", zone: "America/New_York", open: 9, openMin: 30, close: 16 }
			];

			function sessionByKey(key) {
				for (var i = 0; i < SESSIONS.length; i++) {
					if (SESSIONS[i].key === key) return SESSIONS[i];
				}
				return null;
			}

			// Brokers stop trading for one hour at the daily rollover: 00:00–01:00
			// on a GMT+3 server, which is 00:30–01:30 Tehran. Both clocks are
			// fixed-offset, so the window is 21:00–22:00 UTC all year and does not
			// move with anyone's DST.
			var BREAK_START_UTC = 21 * 60;
			var BREAK_END_UTC = 22 * 60;

			function inDailyBreak(instant) {
				var d = new Date(instant);
				var m = d.getUTCHours() * 60 + d.getUTCMinutes();
				return m >= BREAK_START_UTC && m < BREAK_END_UTC;
			}

			// The end of the break window containing or following `instant`.
			function breakEndAfter(instant) {
				var d = new Date(instant);
				var end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, BREAK_END_UTC);
				return end > instant ? end : end + 86400000;
			}

			function breakStartAfter(instant) {
				var d = new Date(instant);
				var start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, BREAK_START_UTC);
				return start > instant ? start : start + 86400000;
			}

			function tzParts(date, timeZone) {
				var dtf = new Intl.DateTimeFormat("en-US", {
					timeZone: timeZone, hour12: false,
					year: "numeric", month: "2-digit", day: "2-digit",
					hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short"
				});
				var p = {};
				dtf.formatToParts(date).forEach(function (x) { if (x.type !== "literal") p[x.type] = x.value; });
				return p;
			}

			function tzOffsetMinutes(date, timeZone) {
				var p = tzParts(date, timeZone);
				var asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
				return Math.round((asUTC - date.getTime()) / 60000);
			}

			// The UTC instant of a wall-clock time on a local calendar date. Two
			// passes settle the case where the first guess lands on the far side
			// of a DST transition.
			function instantAt(y, m, d, hour, minute, timeZone) {
				var guess = Date.UTC(y, m - 1, d, hour, minute);
				for (var i = 0; i < 2; i++) {
					guess = Date.UTC(y, m - 1, d, hour, minute) - tzOffsetMinutes(new Date(guess), timeZone) * 60000;
				}
				return guess;
			}

			function localDatePlus(now, timeZone, offset) {
				var p = tzParts(now, timeZone);
				var shifted = new Date(Date.UTC(+p.year, +p.month - 1, +p.day) + offset * 86400000);
				return {
					y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1,
					d: shifted.getUTCDate(), dow: shifted.getUTCDay()
				};
			}

			function occurrences(session, now, fromDay, toDay) {
				var out = [];
				for (var off = fromDay; off <= toDay; off++) {
					var dt = localDatePlus(now, session.zone, off);
					if (dt.dow === 0 || dt.dow === 6) continue; // markets rest at the weekend
					out.push({
						open: instantAt(dt.y, dt.m, dt.d, session.open, session.openMin || 0, session.zone),
						close: instantAt(dt.y, dt.m, dt.d, session.close, session.closeMin || 0, session.zone),
						dow: dt.dow
					});
				}
				return out.sort(function (a, b) { return a.open - b.open; });
			}

			function sessionState(session, now) {
				var t = now.getTime();
				var occ = occurrences(session, now, -2, 5);
				for (var i = 0; i < occ.length; i++) {
					if (t >= occ[i].open && t < occ[i].close) return { open: true, since: occ[i].open, until: occ[i].close };
				}
				for (var j = 0; j < occ.length; j++) {
					if (occ[j].open > t) return { open: false, nextOpen: occ[j].open, nextClose: occ[j].close };
				}
				return { open: false };
			}

			// The forex week runs from the Sydney open on Monday to the New York
			// close on Friday. Quiet gaps between sessions inside that week are
			// not closures, so they must not be reported as one.
			function marketState(now) {
				var t = now.getTime();
				// Looked up by key, not index: the list is edited from time to
				// time and a shifted index would silently redefine the week.
				// The week does not begin with the Sydney bell: the first hour
				// of Monday's server day is the daily settlement window, so the
				// broker starts quoting when that window ends - 01:30 Tehran -
				// even though Sydney itself rings in earlier.
				var mondayOpens = occurrences(sessionByKey("sydney"), now, -9, 9)
					.filter(function (o) { return o.dow === 1; })
					.map(function (o) { return { open: Math.max(o.open, breakEndAfter(o.open - 1)), dow: o.dow }; });
				var fridayCloses = occurrences(sessionByKey("newyork"), now, -9, 9).filter(function (o) { return o.dow === 5; });

				var lastOpen = null;
				mondayOpens.forEach(function (o) { if (o.open <= t) lastOpen = o.open; });
				var matchingClose = null;
				for (var j = 0; j < fridayCloses.length; j++) {
					if (lastOpen !== null && fridayCloses[j].close > lastOpen) { matchingClose = fridayCloses[j].close; break; }
				}
				if (lastOpen !== null && matchingClose !== null && t >= lastOpen && t < matchingClose) {
					// Inside the trading week, but the broker still shuts for the
					// daily rollover hour. Report that as its own state: it is not
					// the weekend close, and it ends within the hour.
					if (inDailyBreak(t)) {
						return { open: false, onBreak: true, until: matchingClose, resumesAt: breakEndAfter(t) };
					}
					return { open: true, until: matchingClose };
				}
				var nextOpen = null;
				for (var k = 0; k < mondayOpens.length; k++) {
					if (mondayOpens[k].open > t) { nextOpen = mondayOpens[k].open; break; }
				}
				return { open: false, nextOpen: nextOpen };
			}

			function hhmmInZone(instant, timeZone) {
				var p = tzParts(new Date(instant), timeZone);
				return (p.hour % 24 < 10 ? "0" : "") + (p.hour % 24) + ":" + p.minute;
			}

			// A real ticking counter rather than prose. Beyond a day the seconds
			// stop meaning anything, so the day count leads and the clock follows.
			function countdownText(instant, nowMs) {
				var s = Math.max(0, Math.floor((instant - nowMs) / 1000));
				var d = Math.floor(s / 86400);
				var h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
				var pad = function (n) { return (n < 10 ? "0" : "") + n; };
				var clock = fa(pad(h) + ":" + pad(m) + ":" + pad(sec));
				return d > 0 ? fa(d) + " روز و " + clock : clock;
			}

			function untilText(instant, now) {
				var mins = Math.round((instant - now.getTime()) / 60000);
				if (mins <= 0) return "";
				if (mins < 60) return fa(mins) + " دقیقه";
				var h = Math.floor(mins / 60), m = mins % 60;
				if (h < 24) return fa(h) + " ساعت" + (m ? " و " + fa(m) + " دقیقه" : "");
				return fa(Math.round(h / 24)) + " روز";
			}

			// افق واقعیِ همان چیزی که سرور فرستاده. پیش از این «۴۵ روز» در
			// متن نوشته شده بود و عددش جای دیگری - در ورکر - تعریف شده؛ اگر
			// آن عوض می‌شد، این جمله بی‌صدا دروغ می‌گفت.
			// دقیقه‌ی روز به وقت تهران. عمداً از منطقه‌ی انتخابیِ کاربر جدا
			// است: ساعت‌های تقویم همه tehran-based‌اند و نوار زمانی هم روی
			// همان محور کشیده می‌شود، پس مارکرش هم باید از همان ساعت بیاید.
			function tehranMinutesOf(instant) {
				var t = hhmmInZone(instant, TEHRAN).split(":").map(Number);
				return t[0] * 60 + t[1];
			}

			function horizonDays() {
				if (!state.data || !state.data.today || !state.data.horizon_end) return 45;
				var a = Date.parse(state.data.today + "T00:00:00Z");
				var b = Date.parse(state.data.horizon_end + "T00:00:00Z");
				if (isNaN(a) || isNaN(b)) return 45;
				return Math.max(1, Math.round((b - a) / 86400000));
			}


			// ---------- markets view ----------
			// ---------- world map ----------
			// The hero photo (earth-night.jpg, NASA Black Marble, public
			// domain) is pre-cropped offline to lon -180..180 and lat
			// 72..-55, so screen position is a plain linear mapping.
			var MAP_LAT_TOP = 72, MAP_LAT_BOT = -55;
			var PHOTO_ASPECT = 1600 / 565; // the shipped file's pixel size

			// One <use> pointing at a symbol in the sprite at the top of the
			// page, so the same flag can appear on several rows - New York
			// carries both the forex session and the exchange - while its
			// artwork is defined once. xlink:href is set alongside href for
			// webviews predating SVG2.
			var SVG_NS = "http://www.w3.org/2000/svg";
			var XLINK_NS = "http://www.w3.org/1999/xlink";

			// The badge is a span so the coin's border and rounding are plain
			// box decoration; the artwork sits inside it as SVG.
			function flagBadge(code, label) {
				var badge = el("span", "mk-m-flag");
				badge.setAttribute("role", "img");
				badge.setAttribute("aria-label", "پرچم " + label);
				var svg = document.createElementNS(SVG_NS, "svg");
				svg.setAttribute("viewBox", "0 0 512 512");
				svg.setAttribute("aria-hidden", "true");
				var use = document.createElementNS(SVG_NS, "use");
				use.setAttribute("href", "#fi-" + code);
				use.setAttributeNS(XLINK_NS, "xlink:href", "#fi-" + code);
				svg.appendChild(use);
				badge.appendChild(svg);
				return badge;
			}

			// Per-second updaters registered by renderMarkets. Only the text
			// nodes that actually change are touched; rebuilding the whole board
			// every second would throw away scroll position and any transition
			// mid-flight, for no gain.
			var tickers = [];

			// Set when the user arrives at the tab, cleared by the render that
			// consumes it, so the animation plays once per visit rather than on
			// every second-tick rebuild.
			var marketsEntering = true;

			function motionOK() {
				return !window.matchMedia || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			}

			// What a redraw is actually needed for: a market opening or closing.
			// Compared each second so a transition lands on time instead of
			// waiting out a coarse refresh interval.
			function marketsSignature(now) {
				var m = marketState(now);
				var sig = (m.open ? "o" : "c") + (m.onBreak ? "b" : "-");
				SESSIONS.forEach(function (s) { sig += sessionState(s, now).open ? "1" : "0"; });
				return sig;
			}
			var marketsSig = null;

			function spansOf(openM, closeM) {
				// A session running past Tehran midnight is drawn as two segments
				// rather than one bar wrapping off the edge of the track.
				return closeM > openM ? [[openM, closeM]] : [[openM, 1440], [0, closeM]];
			}

			// ---------- the viewing zone ----------
			// Every session already carried its own IANA zone, so the engine was
			// multi-zone from the start; only the axis was nailed to Tehran.
			// This makes that one choice a variable.
			//
			// The broker uses New York close (New York time + seven hours).
			// IANA rules select UTC+2 in US winter and UTC+3 in US summer.
			// Keep broker3 as the storage key so existing choices migrate in place.
			function zoneFor(entry, at) {
				if (entry.key !== "broker3") return entry.zone;
				var offset = tzOffsetMinutes(new Date(at === undefined ? Date.now() : at), "America/New_York") + 420;
				return "Etc/GMT-" + (offset / 60);
			}
			function deviceZone() {
				try {
					return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
				} catch (e) { return "UTC"; }
			}

			var VIEW_ZONES = [
				{ key: "tehran", zone: TEHRAN, name: "تهران" },
				{ key: "device", zone: deviceZone(), name: "وقت گوشی خودم", short: "گوشی شما" },
				{ key: "broker3", zone: "Etc/GMT-2", name: "بروکر", short: "بروکر" },
				{ key: "broker2", zone: "Europe/Berlin", name: "بروکر اروپا", short: "بروکر اروپا" },
				{ key: "gmt", zone: "UTC", name: "GMT" },
				{ key: "london", zone: "Europe/London", name: "لندن" },
				{ key: "newyork", zone: "America/New_York", name: "نیویورک" },
				{ key: "tokyo", zone: "Asia/Tokyo", name: "توکیو" },
				{ key: "sydney", zone: "Australia/Sydney", name: "سیدنی" }
			];

			var VIEW_KEY = "econAppViewZone";

			function storedViewZone() {
				try { return localStorage.getItem(VIEW_KEY); } catch (e) { return null; }
			}

			function viewZoneByKey(key) {
				for (var i = 0; i < VIEW_ZONES.length; i++) {
					if (VIEW_ZONES[i].key === key) return VIEW_ZONES[i];
				}
				return VIEW_ZONES[0];
			}

			var viewZone = viewZoneByKey(storedViewZone() || "tehran");
			function VIEW(at) { return zoneFor(viewZone, at); }
			function viewName() { return viewZone.short || viewZone.name; }

			// "GMT+3:30" - the half-hour offsets are exactly why this is
			// computed rather than written down.
			function offsetLabel(zone, at) {
				var m = tzOffsetMinutes(at || new Date(), zone);
				if (m === 0) return "GMT";
				var sign = m < 0 ? "−" : "+";
				m = Math.abs(m);
				var h = Math.floor(m / 60), mm = m % 60;
				return "GMT" + sign + h + (mm ? ":" + (mm < 10 ? "0" + mm : mm) : "");
			}

			function viewMinutesOf(instant) {
				var t = hhmmInZone(instant, VIEW(instant)).split(":").map(Number);
				return t[0] * 60 + t[1];
			}

			var DOW_FA = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];

			function dayInZone(instant, zone) {
				var p = tzParts(new Date(instant), zone);
				return DOW_FA[new Date(Date.UTC(+p.year, +p.month - 1, +p.day)).getUTCDay()];
			}

			function isoDateInZone(instant, zone) {
				var p = tzParts(new Date(instant), zone);
				return p.year + "-" + p.month + "-" + p.day;
			}

			// ---------- bank holidays ----------
			// The holiday feed is United States only (date.nager.at .../US), so
			// this can only ever speak for the two American rows - and it is
			// keyed on New York's own calendar date, not Tehran's, because a
			// holiday is a New York day.
			//
			// No data is not "no holiday" in a way worth hiding: when the fetch
			// failed, holidays is simply absent and the board behaves exactly
			// as it did before this feature existed.
			function holidayFor(session, instant) {
				if (session.zone !== "America/New_York") return null;
				var list = (state.data && state.data.holidays) || [];
				var date = isoDateInZone(instant, session.zone);
				for (var i = 0; i < list.length; i++) {
					if (list[i] && list[i].date === date) return list[i];
				}
				return null;
			}

			// ---------- flags ----------
			// The same inline sprite the page already ships: no network request,
			// and emoji flags do not render on Windows at all.
			var SVG_NS = "http://www.w3.org/2000/svg";
			var XLINK_NS = "http://www.w3.org/1999/xlink";

			function flagBadge(code, label) {
				var badge = document.createElement("span");
				badge.className = "sb-flag";
				badge.setAttribute("role", "img");
				badge.setAttribute("aria-label", "پرچم " + label);
				var svg = document.createElementNS(SVG_NS, "svg");
				svg.setAttribute("viewBox", "0 0 512 512");
				// The sprite is square and the chip is not: slice crops the flag
				// instead of squashing it, which is what object-fit would do for
				// an <img> but does nothing for an inline svg.
				svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
				svg.setAttribute("aria-hidden", "true");
				var use = document.createElementNS(SVG_NS, "use");
				use.setAttribute("href", "#fi-" + code);
				use.setAttributeNS(XLINK_NS, "xlink:href", "#fi-" + code);
				svg.appendChild(use);
				badge.appendChild(svg);
				return badge;
			}

			// null یعنی «هنوز چیزی انتخاب نشده» و فرق دارد با یک نامِ
			// ثابت: تا وقتی کاربر خودش ردیفی را نزده، کارتِ جزئیات باید
			// سشنی را نشان بدهد که همین حالا باز است.
			//
			// پیش از این روی «لندن» ثابت بود، حتی وقتی لندن بسته و توکیو
			// باز بود - یعنی کارتِ جزئیات در نیمی از شبانه‌روز درباره‌ی
			// بازاری حرف می‌زد که خبری در آن نبود.
			var selectedSession = null;

			function defaultSession(refs, market) {
				var open = null, soonest = null;
				SESSIONS.forEach(function (sx) {
					var it = refs[sx.key];
					if (!it || it.holiday) return;
					if (it.st.open && market.open && !open) open = sx.key;
					if (it.ref.open && (!soonest || it.ref.open < refs[soonest].ref.open)) soonest = sx.key;
				});
				return open || soonest || SESSIONS[0].key;
			}

			// ═══════════════════════════════════════════════════════════
			// اخبار امروز، بالای صفحه‌ی سشن‌ها
			//
			// جای کارتِ «بازار باز است» را گرفت. سه لایه دارد و هر لایه
			// یک سؤالِ متفاوت را جواب می‌دهد:
			//
			//   سه عدد     امروز چقدر سنگین است؟ - یک نگاه، بی‌خواندن.
			//   نوارِ روز  کِی؟ - جای خبرها روی ۲۴ ساعت، با نشانِ «حالا».
			//   فهرست      چه چیزی؟ - بعدی بزرگ، بقیه ریز.
			//
			// همه‌اش از state.data می‌آید که از پیش در حافظه است، پس این
			// بلوک هیچ تماسِ تازه‌ای نمی‌سازد و بلافاصله رسم می‌شود. تنها
			// چیزی که منتظر می‌ماند دکمه‌ی تحلیل است، که خودش خواسته
			// می‌شود.
			// ═══════════════════════════════════════════════════════════
			function buildTodayNews(nowT) {
				var wrap = el("div", "td");

				var head = el("div", "td-head");
				head.appendChild(el("span", "td-title", "اخبار امروز"));
				var more = el("button", "td-more");
				more.type = "button";
				more.textContent = "همه";
				more.addEventListener("click", function () { haptic("light"); setScope("today"); });
				head.appendChild(more);
				wrap.appendChild(head);

				// داده هنوز نیامده - اسکلت، نه یک بلوکِ خالی که شبیه خرابی
				// به نظر برسد.
				if (!state.data) {
					wrap.appendChild(el("div", "td-empty", "در حال بارگذاری اخبار…"));
					return wrap;
				}

				var todays = todaysEvents();
				var past = [], ahead = [];
				todays.forEach(function (e) {
					if (!e.at) { ahead.push(e); return; }
					(new Date(e.at).getTime() <= nowT ? past : ahead).push(e);
				});
				var highs = todays.filter(function (e) { return e.importance === "high"; }).length;

				if (todays.length === 0) {
					// روزِ خالی بیشترین جایی است که این کارت می‌تواند مفید
					// باشد، نه کمترین: آخرِ هفته و تعطیلیِ بانکی، همان
					// روزهایی‌اند که کاربر می‌خواهد بداند کِی دوباره خبری
					// هست. پیش از این فقط می‌نوشت «روز آرامی است» و تمام.
					var quiet = el("div", "td-quiet");
					quiet.appendChild(el("div", "td-quiet-h",
						"امروز خبری برای ارزهای شما نیست"));

					// نزدیک‌ترین خبرِ پیشِ رو، از همان داده‌ای که در حافظه
					// است - بدونِ هیچ تماسِ تازه.
					var ahead = (state.data.events || []).filter(function (x) {
						return x.date > state.data.today;
					});
					if (ahead.length) {
						var nx = ahead[0];
						var line = el("div", "td-quiet-r");
						line.appendChild(el("span", "td-quiet-k", "خبر بعدی"));
						var v = el("span", "td-quiet-v");
						v.appendChild(el("b", null, relDay(nx.date)));
						if (nx.time_tehran) {
							v.appendChild(document.createTextNode(
								" ساعت " + fa(nx.time_tehran.replace("+1", ""))));
						}
						v.appendChild(document.createTextNode(" — " + (nx.short || nx.title || "")));
						line.appendChild(v);
						quiet.appendChild(line);
					}

					// و اگر بازار هم بسته است، تا باز شدنش.
					var mk = marketState(new Date(nowT));
					if (!mk.open && mk.nextOpen) {
						var l2 = el("div", "td-quiet-r");
						l2.appendChild(el("span", "td-quiet-k", "بازار باز می‌شود"));
						var v2 = el("span", "td-quiet-v");
						var cd2 = el("b", null, countdownText(mk.nextOpen, nowT));
						v2.appendChild(cd2);
						v2.appendChild(document.createTextNode(
							" دیگر — " + dayInZone(mk.nextOpen, VIEW(mk.nextOpen)) +
							" ساعت " + fa(hhmmInZone(mk.nextOpen, VIEW(mk.nextOpen)))));
						l2.appendChild(v2);
						quiet.appendChild(l2);
						tickers.push(function (t) { cd2.textContent = countdownText(mk.nextOpen, t); });
					}

					wrap.appendChild(quiet);
					return wrap;
				}

				// ---- سه عدد
				var stats = el("div", "td-stats");
				[
					["مهم امروز", highs, "is-high"],
					["منتشر شده", past.length, ""],
					["مانده", ahead.length, ahead.length ? "is-live" : ""]
				].forEach(function (row) {
					var c = el("div", "td-stat " + row[2]);
					c.appendChild(el("div", "td-stat-n", fa(row[1])));
					c.appendChild(el("div", "td-stat-k", row[0]));
					stats.appendChild(c);
				});
				wrap.appendChild(stats);

				// ---- بعدی، بزرگ
				//
				// «بعدی» تا پایانِ پنجره‌ی انتشارِ خودش بعدی می‌ماند، تا
				// کارت بتواند لحظه‌ی انتشار را نشان بدهد - همان قاعده‌ای
				// که کارتِ بالای صفحه دارد، و عمداً همان، وگرنه دو جای
				// صفحه دو «بعدی» متفاوت می‌گفتند.
				var upcoming = todays.filter(function (e) {
					if (!e.at) return false;
					var t = new Date(e.at).getTime();
					return t > nowT || (!e.actual && t > nowT - RELEASE_HOLD_MS);
				});

				if (upcoming.length) {
					var n0 = upcoming[0];
					var nt = new Date(n0.at).getTime();
					var nx = el("button", "td-next imp-" + (n0.importance || "low"));
					nx.type = "button";
					nx.addEventListener("click", function () { haptic("light"); setScope("today"); });

					var l = el("div", "td-next-l");
					l.appendChild(flagChip(n0));
					var nm = el("div", "td-next-nm");
					nm.appendChild(el("div", "td-next-t", n0.en || n0.title || ""));
					nm.appendChild(el("div", "td-next-s",
						fa(hhmmInZone(nt, VIEW(nt))) +
						(n0.forecast ? " · پیش‌بینی " + n0.forecast : "")));
					l.appendChild(nm);
					nx.appendChild(l);

					var cdv = el("div", "td-next-cd", countdownText(nt, nowT));
					nx.appendChild(cdv);
					tickers.push(function (t) { cdv.textContent = countdownText(nt, t); });
					wrap.appendChild(nx);
				}

				// ---- بقیه‌ی امروز
				//
				// خبرهای گذشته هم می‌آیند، با عددِ واقعی‌شان: کسی که ظهر اپ
				// را باز می‌کند باید بداند صبح چه گذشت، نه فقط چه مانده.
				var rest = todays.filter(function (e) {
					return !upcoming.length || e.event_id !== upcoming[0].event_id;
				});
				if (rest.length) {
					var ul = el("div", "td-rest");
					rest.slice(0, 6).forEach(function (e) {
						var t = e.at ? new Date(e.at).getTime() : 0;
						var done = t && t <= nowT;
						var row = el("button", "td-row imp-" + (e.importance || "low") +
							(done ? " is-done" : ""));
						row.type = "button";
						row.addEventListener("click", function () { haptic("light"); setScope("today"); });
						row.appendChild(el("span", "td-row-h",
							e.time_tehran ? fa(hhmmInZone(t, VIEW(t))) : "—"));
						row.appendChild(el("span", "td-row-t", e.en || e.title || ""));
						row.appendChild(el("span", "td-row-v",
							e.actual ? e.actual : (done ? "—" : (e.forecast || "—"))));
						ul.appendChild(row);
					});
					wrap.appendChild(ul);
				}

				// ---- تحلیل هوش مصنوعی
				//
				// دکمه است نه متنِ آماده: تحلیل یک تماس با مدل است و چند
				// ثانیه طول می‌کشد. اگر همین بالا خودکار بارگذاری می‌شد،
				// اولین چیزی که کاربر با باز کردنِ اپ می‌دید یک بلوکِ در
				// حالِ چرخیدن بود.
				var ai = el("button", "td-ai");
				ai.type = "button";
				ai.appendChild(el("span", "td-ai-i", "✨"));
				ai.appendChild(el("span", null, "تحلیل هوش مصنوعی امروز"));
				ai.addEventListener("click", function () {
					haptic("light");
					setScope("today");
					// تبِ اخبار تازه رسم شده؛ بعد از همان فریم دکمه‌ی
					// تحلیل سرِ جایش است و می‌شود هم صدایش زد و هم به آن
					// اسکرول کرد.
					requestAnimationFrame(function () {
						var card = document.getElementById("aiCard");
						var btn = document.getElementById("btnExplain");
						if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
						if (btn && !btn.disabled) btn.click();
					});
				});
				wrap.appendChild(ai);

				return wrap;
			}

			function renderMarkets(container) {
				var now = new Date();
				var nowT = now.getTime();
				tickers = [];
				marketsSig = marketsSignature(now);
				var animate = marketsEntering && motionOK();
				marketsEntering = false;
				var step = 0;
				var enter = function (node) {
					if (!animate) return node;
					node.classList.add("mk-enter");
					node.style.animationDelay = (step++ * 45) + "ms";
					return node;
				};

				var board = el("div", "sb");
				var market = marketState(now);
				var nowM = viewMinutesOf(nowT);

				// marketState returns a nextOpen only when we are outside the
				// whole Monday-open..Friday-close window, so this flag *is* the
				// weekend - no second weekday calculation that could disagree
				// with the first.
				var weekend = !market.open && !market.onBreak && !!market.nextOpen;

				// ---- هر سشن، پنجره‌ی فعلی یا بعدی‌اش - یک بار
				//
				// بالاتر از جایی که بود حساب می‌شود، چون حالا دیال هم از
				// همین می‌خواند. یک منبع برای دیال و نوارها یعنی آن دو
				// هرگز نمی‌توانند دو ساعتِ متفاوت ادعا کنند.
				var refs = {};
				SESSIONS.forEach(function (s) {
					var ss = sessionState(s, now);
					var r = ss.open ? { open: ss.since, close: ss.until } : { open: ss.nextOpen, close: ss.nextClose };
					refs[s.key] = { st: ss, ref: r, holiday: holidayFor(s, r.open || nowT) };
				});

				// ---- اخبار امروز، جای وضعیتِ بازار
				//
				// این بلوک جای «بازار باز است» را گرفت. دلیلش ساده است:
				// وضعیتِ بازار را خودِ دیالِ زیرش می‌گوید - با عقربه، با
				// کمان‌های روشن، و با ساعتِ وسطش - پس یک کارتِ جدا برای
				// همان حرف، تکرار بود. چیزی که تکرار نبود و هیچ‌جای این
				// صفحه نمی‌آمد، خبرهای امروز بود.
				board.appendChild(enter(buildTodayNews(nowT)));

				// ---- the board card
				var card = el("div", "sb-board");
				var head = el("div", "sb-head");
				head.appendChild(el("span", "sb-title",
					// On a weekend the bars already show each session's *next*
					// window, so the heading must stop claiming they are today's.
					weekend ? "سشن‌ها، در روز کاری بعد" : "امروز، سشن‌های بازار"));

				// وقتی منطقه تهران نیست، برچسب علامت می‌خورد. بدون این، یک
				// انتخابِ فراموش‌شده در این دکمه، کل ساعت‌های تابلو را
				// جابه‌جا می‌کند و از بیرون شبیه «ساعت‌ها اشتباه است» به
				// نظر می‌رسد - نه شبیه «تو منطقه را عوض کرده‌ای».
				var offZone = viewZone.key !== "tehran";
				var tzBtn = el("button", "sb-tz" + (offZone ? " is-off" : ""));
				tzBtn.type = "button";
				tzBtn.setAttribute("aria-expanded", "false");
				var tzLabel = el("span", null,
					"ساعت‌ها به وقت " + viewName() + " · " + offsetLabel(VIEW(), now));
				tzBtn.appendChild(tzLabel);
				tzBtn.appendChild(el("span", "sb-caret", "▼"));
				head.appendChild(tzBtn);
				card.appendChild(head);

				var menu = el("div", "sb-menu");
				menu.hidden = true;
				menu.setAttribute("role", "radiogroup");
				menu.setAttribute("aria-label", "منطقه‌ی زمانی");
				VIEW_ZONES.forEach(function (z) {
					var b = el("button", "sb-opt");
					b.type = "button";
					b.setAttribute("role", "radio");
					b.setAttribute("aria-checked", z.key === viewZone.key ? "true" : "false");
					b.appendChild(el("span", null, z.name));
					b.appendChild(el("span", "sb-off",
						offsetLabel(zoneFor(z, now), now) + " · " + fa(hhmmInZone(nowT, zoneFor(z, nowT)))));
					b.addEventListener("click", function () {
						viewZone = z;
						try { localStorage.setItem(VIEW_KEY, z.key); } catch (e) { /* preference only */ }
						renderList();
					});
					menu.appendChild(b);
				});
				tzBtn.addEventListener("click", function () {
					var open = menu.hidden;
					menu.hidden = !open;
					tzBtn.setAttribute("aria-expanded", open ? "true" : "false");
				});
				card.appendChild(menu);

				var grid = el("div", "sb-grid");

				// ---- hour axis
				var hours = el("div", "sb-hours");
				[0, 3, 6, 9, 12, 15, 18, 21].forEach(function (h) {
					var lab = el("span", "sb-hour", fa(h < 10 ? "0" + h : h));
					lab.style.right = (h * 60 / 1440 * 100) + "%";
					hours.appendChild(lab);
				});
				grid.appendChild(hours);

				// ---- the rollover band, in the viewed zone's minutes
				var brkStart = (BREAK_START_UTC + tzOffsetMinutes(now, VIEW()) + 1440) % 1440;
				var brkEnd = (BREAK_END_UTC + tzOffsetMinutes(now, VIEW()) + 1440) % 1440;

				// ---- هم‌پوشانیِ لندن و نیویورک، یک بار
				//
				// پیش از این فقط برای جمله‌ی زیر نمودار حساب می‌شد. حالا
				// نوارها هم از همین می‌خوانند، پس نوارِ کشیده‌شده و جمله
				// هرگز نمی‌توانند دو بازه‌ی متفاوت بگویند.
				var lo0 = refs.london.ref, ny0 = refs.newyork.ref;
				var ovStart = null, ovEnd = null;
				if (lo0.open && ny0.open && !refs.newyork.holiday && !refs.london.holiday) {
					var a0 = Math.max(lo0.open, ny0.open), z0 = Math.min(lo0.close, ny0.close);
					if (z0 > a0) { ovStart = a0; ovEnd = z0; }
				}
				var ovSpans = ovStart
					? spansOf(viewMinutesOf(ovStart), viewMinutesOf(ovEnd))
					: [];

				// ---- rows
				var rows = el("div", "sb-rows");
				SESSIONS.forEach(function (s) {
					var ss = refs[s.key].st, ref = refs[s.key].ref, hol = refs[s.key].holiday;
					var paused = ss.open && !market.open;
					var live = ss.open && market.open;

					var row = el("button", "sb-row" +
						(live ? " is-live" : "") + (paused ? " is-paused" : "") + (hol ? " is-holiday" : ""));
					row.type = "button";
					// The hue lives on the row, so the flag ring, the bar and the
					// drawer's edge all read it from one place.
					row.style.setProperty("--seg", "var(--sb-" + s.key + ")");
					row.setAttribute("aria-pressed",
						s.key === (selectedSession || defaultSession(refs, market)) ? "true" : "false");
					row.addEventListener("click", function () { selectedSession = s.key; renderList(); });

					var who = el("div", "sb-who");
					who.appendChild(flagBadge(s.flag, s.name));
					var nm = el("div", "sb-nm");
					nm.appendChild(el("div", "sb-name", s.name));
					nm.appendChild(el("div", "sb-st",
						hol ? "تعطیل بانکی" : (live ? "باز" : (paused ? "استراحت" : "بسته"))));
					who.appendChild(nm);
					row.appendChild(who);

					var track = el("div", "sb-track");
					if (hol) {
						// The bar is struck through rather than merely dark: on a
						// bank holiday the session does not happen at all, which
						// is a different thing from "closed right now".
						var hb = el("div", "sb-holiday");
						hb.appendChild(el("span", null, "🏦 تعطیل بانکی — " + (hol.name || "آمریکا")));
						hb.title = "تعطیلی بانکی آمریکا: " + (hol.name || "");
						track.appendChild(hb);
					} else if (ref.open) {
						var openM = viewMinutesOf(ref.open), closeM = viewMinutesOf(ref.close);
						spansOf(openM, closeM).forEach(function (sp, idx) {
							var seg = el("div", "sb-seg");
							seg.style.right = (sp[0] / 1440 * 100) + "%";
							seg.style.width = Math.max(1, (sp[1] - sp[0]) / 1440 * 100) + "%";
							if (live && nowM >= sp[0] && nowM <= sp[1]) {
								var fill = el("div", "sb-fill");
								fill.style.width = ((nowM - sp[0]) / (sp[1] - sp[0]) * 100) + "%";
								seg.appendChild(fill);
							}
							// The hours ride inside the widest segment - one less
							// number to hunt for underneath the chart.
							if (idx === 0 && (sp[1] - sp[0]) > 300) {
								seg.appendChild(el("span", "sb-seg-lab",
									fa(hhmmInZone(ref.open, VIEW(ref.open))) + "–" + fa(hhmmInZone(ref.close, VIEW(ref.close)))));
							}
							track.appendChild(seg);
						});
					}
					// نوارِ هم‌پوشانی، فقط روی همان دو ردیفی که می‌سازندش.
					// روی هر پنج ردیف کشیدنش یعنی ادعای چیزی که سیدنی و
					// توکیو در آن نقشی ندارند.
					if (!hol && ovSpans.length && (s.key === "london" || s.key === "newyork")) {
						ovSpans.forEach(function (sp) {
							var ov = el("div", "sb-ov-band");
							ov.style.right = (sp[0] / 1440 * 100) + "%";
							ov.style.width = Math.max(1, (sp[1] - sp[0]) / 1440 * 100) + "%";
							track.appendChild(ov);
						});
					}

					if (!hol && brkEnd > brkStart) {
						var brk = el("div", "sb-break");
						brk.style.right = (brkStart / 1440 * 100) + "%";
						brk.style.width = ((brkEnd - brkStart) / 1440 * 100) + "%";
						track.appendChild(brk);
					}
					row.appendChild(track);
					rows.appendChild(row);
				});
				grid.appendChild(rows);

				// ---- the single now-line, over every row
				// The plot starts after the label rail, so the offset is measured
				// from the rail's inner edge and the percentage is of the plot
				// width, not of the whole grid. calc keeps that true at any size.
				var line = el("div", "sb-now");
				// Hidden on a weekend: the bars are showing the next working day,
				// so a needle at the current minute points at the wrong day.
				line.hidden = weekend;
				line.style.right = "calc(var(--off) + (100% - var(--off)) * " + (nowM / 1440).toFixed(5) + ")";
				grid.appendChild(line);
				card.appendChild(grid);

				// ---- the London / New York overlap, in one sentence
				// Intersected from the very spans the two bars are drawn from, so
				// it can never claim an hour the chart above does not show, and it
				// follows the DST gap in March and October on its own.
				var ovNote = el("div", "sb-ov");
				if (ovStart) {
					var inNow = false;
					ovSpans.forEach(function (sp) {
						if (nowM >= sp[0] && nowM < sp[1]) inNow = true;
					});
					ovNote.appendChild(document.createTextNode("هم‌پوشانی لندن و نیویورک، "));
					ovNote.appendChild(el("b", null,
						fa(hhmmInZone(ovStart, VIEW(ovStart))) + "–" + fa(hhmmInZone(ovEnd, VIEW(ovEnd)))));
					ovNote.appendChild(document.createTextNode(
						inNow && market.open
							? " — همین حالا، پرنوسان‌ترین ساعت‌های روز"
							: " — پرنوسان‌ترین ساعت‌های روز"));
				} else if (refs.newyork.holiday) {
					ovNote.textContent = "امروز تعطیلی بانکی آمریکاست — هم‌پوشانی لندن و نیویورک در کار نیست.";
				} else {
					ovNote.textContent = "لندن و نیویورک امروز هم‌پوشانی ندارند.";
				}
				card.appendChild(ovNote);

				// ---- detail drawer for the selected row
				// Only the row you tapped: five rows each carrying three numbers
				// is a wall, and four of them are numbers you did not ask for.
				var sel = sessionByKey(selectedSession || defaultSession(refs, market)) || SESSIONS[0];
				var selRef = refs[sel.key];
				var live2 = selRef.st.open && market.open, paused2 = selRef.st.open && !market.open;
				var d = el("div", "sb-detail");
				d.style.setProperty("--seg", "var(--sb-" + sel.key + ")");
				var dhead = el("div", "sb-dhead");
				dhead.appendChild(el("b", null, sel.name));
				dhead.appendChild(el("span", null,
					selRef.holiday ? "— تعطیل بانکی"
						: (live2 ? "— باز است" : (paused2 ? "— در استراحت" : "— بسته است"))));
				d.appendChild(dhead);

				if (selRef.holiday) {
					var note = el("div", "sb-dnote");
					note.appendChild(document.createTextNode("🏦 امروز در آمریکا تعطیلی بانکی است: "));
					note.appendChild(el("b", null, selRef.holiday.name || "تعطیل رسمی"));
					note.appendChild(document.createTextNode("."));
					d.appendChild(note);
				} else if (selRef.ref.open) {
					var c1 = el("div", "sb-dt");
					c1.appendChild(el("div", "sb-dk", "به وقت " + viewName()));
					c1.appendChild(el("div", "sb-dv",
						fa(hhmmInZone(selRef.ref.open, VIEW(selRef.ref.open))) + "–" + fa(hhmmInZone(selRef.ref.close, VIEW(selRef.ref.close)))));
					d.appendChild(c1);

					var c2 = el("div", "sb-dt");
					c2.appendChild(el("div", "sb-dk", "به وقت محلی"));
					c2.appendChild(el("div", "sb-dv",
						fa(hhmmInZone(selRef.ref.open, sel.zone)) + "–" + fa(hhmmInZone(selRef.ref.close, sel.zone))));
					d.appendChild(c2);

					var c3 = el("div", "sb-dt");
					c3.appendChild(el("div", "sb-dk",
						live2 ? "تا بسته شدن" : (paused2 ? "تا از سرگیری" : "تا باز شدن")));
					var tgt = paused2 ? (market.resumesAt || market.nextOpen) : (live2 ? selRef.ref.close : selRef.ref.open);
					var dv = el("div", "sb-dv is-cd", countdownText(tgt, nowT));
					c3.appendChild(dv);
					d.appendChild(c3);
					tickers.push(function (t) { dv.textContent = countdownText(tgt, t); });
				}
				card.appendChild(d);
				board.appendChild(enter(card));

				// ---- city clocks
				var clocks = el("div", "sb-clocks");
				// NYSE is America/New_York, the same zone New York already shows.
				// A fifth card would have been a clock that can never differ.
				SESSIONS.filter(function (s) { return s.key !== "nyse"; }).forEach(function (s) {
					var ss = refs[s.key].st;
					var c = el("div", "sb-ck" + (ss.open && market.open && !refs[s.key].holiday ? " is-live" : ""));
					c.style.setProperty("--ck", "var(--sb-" + s.key + ")");

					// روز یا شب، از ساعتِ محلیِ همان شهر.
					//
					// چهار عدد کنار هم بودند و هیچ‌کدام نمی‌گفت آنجا شب
					// است یا روز؛ خواندنش یعنی حساب کردنِ اختلافِ ساعت در
					// ذهن. مرز ۶ تا ۱۸ است - ساده و به‌اندازه‌ی کافی درست
					// برای چیزی که فقط یک نشانه است، نه یک ادعای نجومی.
					var lh = Number(hhmmInZone(nowT, s.zone).slice(0, 2));
					var day = lh >= 6 && lh < 18;
					var mark = el("div", "sb-ck-dn", day ? "☀" : "☾");
					mark.title = day ? "روز است" : "شب است";
					c.appendChild(mark);

					c.appendChild(el("div", "sb-ck-city", s.name));
					var ct = el("div", "sb-ck-time", fa(hhmmInZone(nowT, s.zone)));
					c.appendChild(ct);
					c.appendChild(el("div", "sb-ck-day", dayInZone(nowT, s.zone)));
					clocks.appendChild(c);
					tickers.push(function (t) { ct.textContent = fa(hhmmInZone(t, s.zone)); });
				});
				board.appendChild(enter(clocks));

				container.appendChild(board);
			}

			// ---------- month grid ----------
			function renderList() {
				var list = document.getElementById("list");
				list.textContent = "";

				// منطقه‌ی زمانی از همین‌جا عوض می‌شود، و ساعتِ بنر همان
				// منطقه را نشان می‌دهد. بدونِ این، تا تیکِ بعدی - یک ثانیه
				// - بنر ساعتِ منطقه‌ی قبلی را نگه می‌داشت.
				paintBrandClock();

				// Session hours are computed from the clock alone, so this tab
				// works whether or not the release data ever arrived.
				if (!state.membershipVerified) {
					if (state.failure) paintError();
					return;
				}
				if (state.scope === "markets") {
					renderMarkets(list);
					return;
				}

				// Every other tab reads state.data. Reaching them before it
				// exists - a failed load, or a tab tapped while the first
				// request is still in flight - used to throw partway through
				// and leave the list empty.
				if (!state.data) {
					if (state.failure) paintError();
					else for (var i = 0; i < 3; i++) list.appendChild(el("div", "skel"));
					return;
				}

				// A search spans every loaded day, so the month grid would only
				// hide the results.

				// The timeline is about today specifically, so it belongs to the
				// today tab and not to a search across 45 days.

				if (state.query) {
					var found = visibleEvents();
					var note = el("p", "search-note");
					note.textContent = found.length === 0
						? "چیزی پیدا نشد."
						: "‏" + fa(found.length) + " نتیجه در " + fa(horizonDays()) + " روز آینده";
					list.appendChild(note);
				}

				var events = visibleEvents();
				if (events.length === 0) {
					if (state.query) return; // the search note already said so
					// حالتِ خالی باید بگوید *چرا* خالی است و یک راه بدهد.
					//
					// «با این فیلتر چیزی نیست» درست بود ولی بی‌فایده: فیلتر
					// سه چیز است - ارز، سطحِ اهمیت، و بازه - و کاربر
					// نمی‌دانست کدامشان. بدتر اینکه انتخابِ ارز تا همین
					// امروز فقط در تبِ تنظیمات بود، پس راهِ برگشت در صفحه‌ی
					// دیگری بود و این صفحه اشاره‌ای به آن نمی‌کرد.
					//
					// ترتیبِ بررسی از محتمل‌ترین علت شروع می‌شود، و هر شاخه
					// دکمه‌ی خودش را می‌دهد نه یک دکمه‌ی عمومی.
					var sub = state.data.subscription;
					var chosen = (sub && sub.currencies && sub.currencies.length)
						? sub.currencies : ["USD"];
					var onlyOne = chosen.length === 1;
					var filtered = state.importance !== "all";

					var empty = el("div", "empty");
					empty.appendChild(el("span", "big", "🗓"));

					if (onlyOne) {
						empty.appendChild(document.createTextNode(
							"با " + chosen[0] + " تنها، " +
							(state.scope === "today" ? "امروز" : "این هفته") + " خبری نیست."));
						empty.appendChild(document.createElement("br"));
						// یورو و پوند: پرخبرترین ارزها بعد از دلار، و همان
						// دو تایی که تقریباً همیشه فهرست را پر می‌کنند.
						var add = ["EUR", "GBP"].filter(function (c) { return chosen.indexOf(c) < 0; });
						if (add.length) {
							var turn = el("button", "chip", "روشن کردن " +
								add.map(function (c) { return c === "EUR" ? "یورو" : "پوند"; }).join(" و "));
							turn.type = "button";
							turn.style.marginTop = "12px";
							turn.addEventListener("click", function () { addCurrencies(add); });
							empty.appendChild(turn);
						}
					} else if (filtered) {
						empty.appendChild(document.createTextNode(
							"با فیلترِ «" +
							(state.importance === "high" ? "خیلی مهم" : "مهم به بالا") +
							"»، " + (state.scope === "today" ? "امروز" : "این هفته") + " خبری نیست."));
						empty.appendChild(document.createElement("br"));
						var all = el("button", "chip", "نمایش همه‌ی خبرها");
						all.type = "button";
						all.style.marginTop = "12px";
						all.addEventListener("click", function () {
							state.importance = "all";
							haptic("select");
							document.querySelectorAll(".chip[data-imp]").forEach(function (b) {
								b.setAttribute("aria-pressed", b.dataset.imp === "all" ? "true" : "false");
							});
							renderList();
						});
						empty.appendChild(all);
					} else {
						empty.appendChild(document.createTextNode(
							state.scope === "today"
								? "امروز خبری ثبت نشده — روز آرامی است."
								: "در این هفته خبری ثبت نشده."));
					}

					// روزِ خالی در آخر هفته و تعطیلیِ بانکی طبیعی است، پس
					// راهِ «کلِ هفته» همیشه کنارِ بقیه می‌ماند.
					if (state.scope === "today" && state.data.events.length > 0) {
						var jump = el("button", "chip", "نمایش کل هفته");
						jump.type = "button";
						jump.style.marginTop = "12px";
						jump.style.marginInlineStart = "6px";
						jump.addEventListener("click", function () {
							setScope("week");
							haptic("select");
							renderList();
						});
						empty.appendChild(jump);
					}
					list.appendChild(empty);
					return;
				}

				// امروز، یک مرز میان «منتشر شده» و «پیش رو». اولین سؤال کسی که
				// ظهر اپ را باز می‌کند همین است: چه چیزی را از دست داده‌ام و
				// چه چیزی مانده - و فهرستی که فقط ردیف‌های گذشته را کم‌رنگ
				// می‌کرد جوابش را نمی‌داد.
				//
				// فقط روی تب امروز و بدون جستجو: در نمای هفته و ماه، هر روز
				// سرتیتر خودش را دارد و این مرز فقط شلوغی اضافه می‌کرد.
				// مرز از روی «جای» اولین رویدادِ نیامده پیدا می‌شود، نه از روی
				// «تعداد» رویدادهای گذشته. این دو همیشه یکی نیستند: خبری که
				// ساعتش «۰۰:۳۰ فردا» است در مرتب‌سازی اولِ فهرست می‌نشیند
				// ولی هنوز نیامده. شمردن، مرز را وسط بخش گذشته می‌انداخت.
				//
				// اگر فهرست دو تکه‌ی تمیز نبود، مرز اصلاً کشیده نمی‌شود -
				// خطی که جای اشتباه بیفتد بدتر از نبودنش است.
				var splitAt = null;
				if (state.scope === "today" && !state.query) {
					var now = Date.now();
					var isPast = function (e) { return !!e.at && new Date(e.at).getTime() < now; };
					var first = events.findIndex(function (e) { return !isPast(e); });
					if (first > 0 && events.slice(0, first).every(isPast)) splitAt = first;
				}

				var lastDate = null;
				var dayBuf = [];
				var flushDay = function () {
					if (dayBuf.length) { appendClustered(list, dayBuf); dayBuf = []; }
				};
				events.forEach(function (e, idx) {
					// سرتیتر روز اول می‌آید، بعد مرز. برعکسش «منتشر شده» را
					// بالای تاریخ می‌انداخت، انگار عنوانِ چیزی است که هنوز
					// شروع نشده.
					if (e.date !== lastDate) {
						flushDay();
						lastDate = e.date;
						var head = el("div", "day-head");
						var dateBox = el("span", "date");
						dateBox.appendChild(el("span", "fa", jalaliLabel(e.date)));
						// dir روی خودِ عنصر، نه فقط یک span: رشته‌ی لاتین در
						// جمله‌ی راست‌چین بدونِ آن وارونه خوانده می‌شود.
						var greg = el("span", "greg", gregorianLabel(e.date));
						greg.dir = "ltr";
						dateBox.appendChild(greg);
						head.appendChild(dateBox);
						var rel = relDay(e.date);
						if (rel) head.appendChild(el("span", "rel", rel));
						list.appendChild(head);

						(state.data.holidays || []).forEach(function (h) {
							if (h.date === e.date) {
								list.appendChild(el("div", "holiday", "🏦 تعطیلی بانکی آمریکا — " + h.name));
							}
						});
					}
					if (splitAt !== null && idx === 0) {
						list.appendChild(el("div", "split", "منتشر شده (" + fa(splitAt) + ")"));
					}
					if (splitAt !== null && idx === splitAt) {
						flushDay();
						list.appendChild(el("div", "split", "پیش رو (" + fa(events.length - splitAt) + ")"));
					}
					dayBuf.push(e);
				});
				flushDay();
			}

			function renderAlerts() {
				var s = state.data.subscription;
				var card = document.getElementById("alertsCard");
				// Null when the alert settings could not be fetched. Showing the
				// switches in a guessed state would be worse than hiding them:
				// the next tap would write that guess back and could silently
				// unsubscribe someone who is subscribed.
				if (!s) { card.hidden = true; return; }
				card.hidden = false;

				// «فقط برای خبرهای دلار» ثابت نوشته شده بود و از وقتی کاربر
				// می‌تواند ارز انتخاب کند، دروغ می‌گفت: کسی که یورو را روشن
				// کرده بود، هشدارِ یورو می‌گرفت و زیرِ کلید می‌خواند فقط
				// دلار.
				renderAlertScope();

				document.getElementById("swSubscribed").setAttribute("aria-checked", s.subscribed ? "true" : "false");
				renderLevels();

				var btns = document.querySelectorAll("#minutes button");
				for (var i = 0; i < btns.length; i++) {
					btns[i].setAttribute("aria-pressed",
						Number(btns[i].getAttribute("data-m")) === Number(s.alert_minutes) ? "true" : "false");
				}
				document.getElementById("alertOptions").className = s.subscribed ? "" : "alerts-disabled";
				renderAlertPreview();
				renderZoneCard();
			}

			// ── سطحِ اهمیت ───────────────────────────────────────────
			//
			// آینه‌ی bot/src/econ/levels.js است؛ اگر آن فهرست عوض شد، این
			// هم باید عوض شود. سرور مقادیرِ ناشناخته را دور می‌ریزد، پس
			// ناهماهنگی بدترین حالتش نادیده گرفته شدنِ یک سطح است.
			//
			// رنگِ فارسی عمداً نوشته شده: «مهم» در حرفِ روزمره یعنی همان
			// نارنجیِ فارکس‌فکتوری، و بدونِ نامِ رنگ هیچ‌کس مطمئن نیست
			// کدام کلید کدام خبر است.
			var ALERT_LEVELS = [
				{ key: "high", fa: "خیلی مهم", dot: "🔴", color: "قرمز" },
				{ key: "medium", fa: "مهم", dot: "🟠", color: "نارنجی" },
				{ key: "low", fa: "کم‌اهمیت", dot: "🟡", color: "زرد" }
			];
			var LEVEL_DEFAULT = ["high", "medium"];

			// خالی یعنی پیش‌فرض، نه «هیچ»: ردیف‌های قدیمی ستون ندارند و
			// نشان دادنِ سه کلیدِ خاموش به کسی که دارد هشدار می‌گیرد، دروغ
			// است.
			function subLevels(s) {
				var list = (s && s.alert_levels) || [];
				var out = [];
				ALERT_LEVELS.forEach(function (l) {
					if (list.indexOf(l.key) >= 0) out.push(l.key);
				});
				return out.length ? out : LEVEL_DEFAULT.slice();
			}

			function renderLevels() {
				var box = document.getElementById("levels");
				var s = state.data && state.data.subscription;
				if (!box || !s) return;
				var on = subLevels(s);
				box.textContent = "";
				ALERT_LEVELS.forEach(function (l) {
					var active = on.indexOf(l.key) >= 0;
					var b = el("button", "lvl lvl-" + l.key + (active ? " on" : ""));
					b.type = "button";
					b.setAttribute("aria-pressed", active ? "true" : "false");
					b.appendChild(el("span", "lvl-dot", l.dot));
					b.appendChild(el("span", "lvl-fa", l.fa));
					b.appendChild(el("span", "lvl-color", l.color));
					b.addEventListener("click", function () { toggleAlertLevel(l.key); });
					box.appendChild(b);
				});
			}

			function toggleAlertLevel(key) {
				var s = state.data && state.data.subscription;
				if (!s || state.saving) return;
				var before = subLevels(s);
				var next = before.filter(function (k) { return k !== key; });
				if (next.length === before.length) {
					next = ALERT_LEVELS.map(function (l) { return l.key; })
						.filter(function (k) { return before.indexOf(k) >= 0 || k === key; });
				}
				// آخرین سطح خاموش نمی‌شود - همان قاعده‌ی سمتِ ربات. کسی که
				// هیچ سطحی نداشته باشد مشترک می‌ماند و هیچ‌وقت چیزی نمی‌گیرد،
				// و از بیرون با «ربات خراب است» یکی است. برای نخواستنِ
				// هشدار، کلیدِ خودِ اشتراک هست.
				if (!next.length) {
					if (tg && tg.showAlert) tg.showAlert("دستِ‌کم یک سطح باید روشن بماند. برای قطعِ کاملِ هشدارها، کلیدِ بالا را خاموش کنید.");
					return;
				}
				s.alert_levels = next;
				haptic("select");
				renderLevels();
				renderAlertPreview();
				saveSubscription({ undoLevels: before });
			}

			// میان‌بُرهای ارز. اینجا وصل می‌شوند نه داخلِ renderCurrencies،
			// چون آن تابع هر بار کارت‌ها را از نو می‌سازد و این دو دکمه در
			// HTML ثابت‌اند - وصل کردنشان در هر رندر یعنی چند شنونده روی یک
			// دکمه و چند ذخیره با یک ضربه.
			function wireCurrencyShortcuts() {
				var all = document.getElementById("curAll");
				var usd = document.getElementById("curUsd");
				if (all) {
					all.addEventListener("click", function () {
						setCurrencies(CURRENCIES.map(function (c) { return c.code; }));
					});
				}
				if (usd) {
					usd.addEventListener("click", function () { setCurrencies(["USD"]); });
				}
			}

			function render() {
				renderBrandLive();
				renderHero();
				renderNext();
				renderList();
				renderAlerts();
				renderCurrencies();
				document.getElementById("aiCard").hidden = false;
				// renderNext and renderAlerts each reveal their own card, so the
				// visibility rules for the current tab are re-applied last.
				setScope(state.scope);
			}

			// ---------- network ----------
			function callOnce(url, payload) {
				return fetch(url, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(payload)
				}).then(function (res) {
					return res.json().catch(function () { return {}; }).then(function (body) {
						if (!res.ok || body.success === false) {
							var err = new Error(body.error || ("خطای سرور (" + res.status + ")"));
							err.status = res.status;
							err.membershipRequired = !!body.membership_required;
							err.membershipUnavailable = body.error === "membership_unavailable";
							err.joinUrl = body.join_url || null;
							if (body.message) err.publicMessage = body.message;
							throw err;
						}
						return body;
					});
				});
			}

			function call(payload) {
				payload.initData = tg ? tg.initData : "";
				return callOnce(API, payload).catch(function (err) {
					if (err.membershipRequired || err.membershipUnavailable || err.status === 401 || !err.status) lockForMembership(err);
					throw err;
				});
			}

			// Remembered so a later renderList can put the message back. Without
			// this, switching tabs after a failed load wiped the error box and
			// its retry button, leaving a blank screen with no way out.
			function showError(message, retryable) {
				state.failure = { message: message, retryable: retryable };
				paintError();
				document.getElementById("heroSub").textContent = "—";
			}

			function paintError() {
				var list = document.getElementById("list");
				list.textContent = "";
				var box = el("div", "error", state.failure.message);
				if (state.failure.retryable) {
					var btn = el("button", null, "تلاش دوباره");
					btn.addEventListener("click", load);
					box.appendChild(btn);
				}
				list.appendChild(box);
			}

			function lockForMembership(err) {
				state.membershipVerified = false;
				state.data = null;
				document.getElementById("memberApp").hidden = true;
				document.getElementById("membershipWall").hidden = false;
				document.getElementById("membershipMessage").textContent = (err && err.status === 401) ? "تلگرام نتوانست هویت شما را تأیید کند؛ برنامه را از داخل ربات دوباره باز کنید." : (err && err.publicMessage || "بررسی عضویت فعلاً ممکن نیست. دوباره تلاش کنید.");
				var join = document.getElementById("membershipJoin");
				join.hidden = !(err && err.joinUrl);
				if (err && err.joinUrl) join.href = err.joinUrl;
			}

			function load() {
				return call({ action: "data" })
					.then(function (body) {
						state.membershipVerified = true;
						state.data = body;
						state.failure = null;
						document.getElementById("membershipWall").hidden = true;
						document.getElementById("memberApp").hidden = false;
						// Landing on an empty "today" makes a working app look
						// broken, and today is empty every weekend. Fall to the
						// week whenever today has nothing — an empty screen is
						// worse than ignoring the remembered tab, and this
						// override is deliberately not persisted.
						if (state.scope === "today" && todaysEvents().length === 0) setScope("week");
						render();
					})
					.catch(function (err) {
						lockForMembership(err);
						if (err.status === 401) {
							showError("تلگرام نتونست هویتت رو تأیید کنه. برنامه رو ببند و دوباره از دکمه‌ی داخل ربات بازش کن.", false);
						} else {
							showError("دریافت اطلاعات ناموفق بود.", true);
						}
					});
			}

			// ── انتخاب ارز ────────────────────────────────────────────────
			//
			// فهرست اینجا تکرارِ bot/src/econ/currencies.js است و راهِ فراری
			// ندارد: آن ماژول در ورکر اجرا می‌شود و این فایل در مرورگرِ
			// کاربر. درست‌ترین کارِ ممکن این است که سرور تنها مرجعِ اعتبار
			// بماند - parseCurrencies هر کدِ ناشناخته را دور می‌ریزد - پس
			// اگر این دو روزی از هم دور بیفتند، نتیجه‌اش گم شدنِ یک گزینه
			// است، نه ذخیره‌ی چیزی خراب.
			var CURRENCIES = [
				{ code: "USD", fa: "دلار آمریکا" },
				{ code: "EUR", fa: "یورو" },
				{ code: "GBP", fa: "پوند انگلیس" },
				{ code: "JPY", fa: "ین ژاپن" },
				{ code: "AUD", fa: "دلار استرالیا" },
				{ code: "CAD", fa: "دلار کانادا" },
				{ code: "NZD", fa: "دلار نیوزیلند" },
				{ code: "CHF", fa: "فرانک سوئیس" }
			];

			// زیرنویسِ کلیدِ هشدار همان فهرستِ ارزهاست، پس هر جا آن فهرست
			// عوض می‌شود این هم باید عوض شود - از renderCurrencies هم صدا
			// زده می‌شود، نه فقط از renderAlerts.
			function renderAlertScope() {
				var node = document.getElementById("alertScope");
				var sub = state.data && state.data.subscription;
				if (!node || !sub) return;
				var picked = sub.currencies && sub.currencies.length ? sub.currencies : ["USD"];
				node.textContent = "فقط برای خبرهای ";
				// کدها لاتین‌اند و در جمله‌ی راست‌چین بدونِ bdi وارونه
				// می‌شوند: «USD، EUR» تبدیل می‌شد به «EUR ،USD».
				var codes = document.createElement("bdi");
				codes.dir = "ltr";
				codes.textContent = picked.join(", ");
				node.appendChild(codes);
			}

			// «اصلی» و «کالایی»: چهار ارزی که بیشترِ خبرها مالِ آن‌هاست، و
			// بقیه. مرز از خودِ داده می‌آید نه از سلیقه - چهار ارزِ اول
			// تقریباً همه‌ی رویدادهای پرتکرار را می‌سازند.
			var MAJORS = ["USD", "EUR", "GBP", "JPY"];

			function renderCurrencies() {
				var main = document.getElementById("curGridMain");
				var rest = document.getElementById("curGridRest");
				var sub = state.data && state.data.subscription;
				if (!main || !rest || !sub) return;
				var chosen = sub.currencies && sub.currencies.length ? sub.currencies : ["USD"];
				main.textContent = "";
				rest.textContent = "";
				CURRENCIES.forEach(function (c) {
					var grid = MAJORS.indexOf(c.code) >= 0 ? main : rest;
					var on = chosen.indexOf(c.code) >= 0;
					var b = el("button", "cur" + (on ? " on" : ""));
					b.type = "button";
					b.setAttribute("aria-pressed", on ? "true" : "false");
					if (FLAG_TINT[c.code]) b.style.setProperty("--tint", FLAG_TINT[c.code]);
					b.appendChild(flagChip({ currency: c.code }));
					b.appendChild(el("span", "cur-code", c.code));
					b.appendChild(el("span", "cur-fa", c.fa));
					b.addEventListener("click", function () { toggleCurrency(c.code); });
					grid.appendChild(b);
				});
				renderAlertScope();
				renderAlertPreview();
			}

			// ── میان‌بُرها ────────────────────────────────────────────
			//
			// «همه» هشت ضربه را یکی می‌کند و «فقط دلار» همان حالتی است که
			// بیشترِ کاربرها با آن شروع می‌کنند. هر دو از همان مسیرِ
			// ذخیره‌ی بقیه می‌روند، پس بازخوانی و برگردانی‌شان هم همان است.
			function setCurrencies(list) {
				var sub = state.data && state.data.subscription;
				if (!sub || state.saving) return;
				var before = (sub.currencies && sub.currencies.length ? sub.currencies : ["USD"]).slice();
				var next = CURRENCIES.map(function (c) { return c.code; })
					.filter(function (x) { return list.indexOf(x) >= 0; });
				if (!next.length) return;
				if (next.join() === before.join()) return;
				sub.currencies = next;
				haptic("select");
				renderCurrencies();
				saveSubscription({ undo: before });
			}

			// ── پیش‌نمایشِ پیامِ هشدار ─────────────────────────────────
			//
			// کاربر «۵ دقیقه» را انتخاب می‌کند ولی نمی‌داند چه چیزی قرار
			// است برسد. یک نمونه‌ی واقعی - نه متنِ ساختگی - هم توضیح است
			// هم اطمینان.
			//
			// خبرِ نمونه از خودِ داده برداشته می‌شود: نزدیک‌ترین خبرِ مهمِ
			// پیشِ رو. اگر چنین خبری نبود، نمونه‌ای خنثی می‌رود تا کارت
			// خالی نماند.
			function renderAlertPreview() {
				var box = document.getElementById("alertPreview");
				var body = document.getElementById("apBody");
				var sub = state.data && state.data.subscription;
				if (!box || !body || !sub) return;

				// وقتی هشدار خاموش است، پیش‌نمایش هم معنی ندارد.
				box.hidden = !sub.subscribed;
				if (!sub.subscribed) return;

				var mins = Number(sub.alert_minutes) || 15;
				var now = Date.now();
				// نمونه از میانِ همان سطح‌هایی برداشته می‌شود که کاربر روشن
				// کرده. پیش از این «کم‌اهمیت» ثابت کنار گذاشته می‌شد، یعنی
				// کسی که فقط کم‌اهمیت را روشن داشت، پیش‌نمایشی می‌دید که
				// هیچ‌وقت برایش نمی‌آمد.
				var lv = subLevels(sub);
				var pick = (state.data.events || []).filter(function (e) {
					if (!e.at || lv.indexOf(e.importance) < 0) return false;
					return new Date(e.at).getTime() > now;
				})[0];

				body.textContent = "";
				var l1 = el("div", "ap-l1");
				l1.appendChild(document.createTextNode("⏳ " + fa(mins) + " دقیقه تا "));
				l1.appendChild(el("b", null, pick ? (pick.short || pick.title || "") : "نرخ بهره فدرال"));
				body.appendChild(l1);

				var l2 = el("div", "ap-l2");
				var t = pick && pick.time_tehran ? fa(pick.time_tehran.replace("+1", "")) : "۱۶:۰۰";
				var f = pick && pick.forecast ? pick.forecast : "5.25%";
				l2.textContent = t + " · پیش‌بینی " + f;
				body.appendChild(l2);

				if (!pick) body.appendChild(el("div", "ap-note", "نمونه — خبرِ مهمی در پیش نیست"));
			}

			// ── ردیفِ منطقه‌ی زمانی در تنظیمات ────────────────────────
			//
			// همان انتخابی که ساعتِ بنر باز می‌کند. دو جا، یک مقدار: اینجا
			// جایی است که کاربر دنبالش می‌گردد، و آنجا جایی است که عددش را
			// می‌بیند.
			function renderZoneCard() {
				var card = document.getElementById("zoneCard");
				var nm = document.getElementById("zoneCardName");
				var off = document.getElementById("zoneCardOff");
				if (!card || !nm || !off) return;
				nm.textContent = viewZone.name;
				off.textContent = offsetLabel(VIEW(), new Date()) +
					" · ساعت " + fa(hhmmInZone(Date.now(), VIEW()));
			}

			// چند ارز را با یک ذخیره روشن می‌کند.
			//
			// چرا جدا از toggleCurrency: صدا زدنِ پشتِ سرِ هم آن تابع کار
			// نمی‌کند. هر بار از روی sub.currencies حساب می‌کند و بینشان
			// یک ذخیره و یک بازخوانی می‌نشیند، پس دومی یا روی مقدارِ کهنه
			// می‌نشیند و اولی را پاک می‌کند، یا با state.saving بی‌صدا رد
			// می‌شود. با تایمر فاصله انداختن هم فقط شانس را بالا می‌برد،
			// حلش نمی‌کند.
			function addCurrencies(codes) {
				var sub = state.data && state.data.subscription;
				if (!sub || state.saving) return;
				var before = (sub.currencies && sub.currencies.length ? sub.currencies : ["USD"]).slice();
				var list = before.slice();
				codes.forEach(function (c) { if (list.indexOf(c) < 0) list.push(c); });
				if (list.length === before.length) return;
				sub.currencies = CURRENCIES.map(function (c) { return c.code; })
					.filter(function (x) { return list.indexOf(x) >= 0; });
				haptic("select");
				renderCurrencies();
				saveSubscription({ undo: before });
			}

			function toggleCurrency(code) {
				var sub = state.data && state.data.subscription;
				if (!sub || state.saving) return;
				var before = (sub.currencies && sub.currencies.length ? sub.currencies : ["USD"]).slice();
				var list = before.slice();
				var at = list.indexOf(code);
				if (at >= 0) {
					// آخرین ارز خاموش نمی‌شود: نمای خالی از نمای پر بدتر است و
					// کاربر فکر می‌کند چیزی شکسته.
					if (list.length === 1) {
						if (tg && tg.showAlert) tg.showAlert("دست‌کم یک ارز باید روشن بماند.");
						return;
					}
					list.splice(at, 1);
				} else {
					list.push(code);
				}
				// ترتیبِ فهرستِ اصلی حفظ می‌شود تا هر بار جای دکمه‌ها عوض نشود.
				sub.currencies = CURRENCIES.map(function (c) { return c.code; })
					.filter(function (x) { return list.indexOf(x) >= 0; });
				haptic("select");
				renderCurrencies();
				saveSubscription({ undo: before });
			}

			function saveSubscription(opts) {
				if (state.saving) return;
				state.saving = true;
				// چه چیزی باید برگردد اگر ذخیره شکست بخورد. بدونِ این، خطای
				// یک تغییرِ ارز، کلیدِ هشدار را برمی‌گرداند - کاری که کاربر
				// اصلاً نکرده بود.
				var undo = opts && opts.undo;
				var undoLevels = opts && opts.undoLevels;
				var s = state.data.subscription;
				call({
					action: "subscribe",
					subscribed: s.subscribed,
					alert_minutes: s.alert_minutes,
					alert_levels: subLevels(s),
					// سرور مقادیرِ ناشناخته را خودش دور می‌ریزد، پس اگر روزی
					// فهرستِ اینجا با فهرستِ ربات فرق کرد، بدترین حالتش نادیده
					// گرفته شدنِ یک کد است، نه ذخیره‌ی چیزی نامعتبر.
					currencies: s.currencies
				})
					.then(function (body) {
						// مقدارِ ذخیره‌شده مرجع است، نه چیزی که فرستادیم: اگر
						// سرور کدی را دور ریخته باشد، صفحه باید همان را نشان
						// بدهد.
						if (body && body.subscription) {
							state.data.subscription = body.subscription;
							if (undo) {
								renderCurrencies();
								// فیلترِ ارز سمتِ سرور اعمال می‌شود - اپ
								// رویدادهای ارزهای خاموش را اصلاً دریافت
								// نمی‌کند. پس بدونِ این خواندنِ دوباره،
								// روشن کردنِ یورو هیچ خبری به فهرست اضافه
								// نمی‌کرد تا وقتی کاربر خودش بروزرسانی
								// بزند؛ و از بیرون شبیه «کار نمی‌کند» بود.
								load();
							}
							// مقدارِ ذخیره‌شده ممکن است با چیزی که فرستادیم
							// یکی نباشد (سرور سطحِ ناشناخته را دور می‌ریزد)،
							// پس کلیدها از روی همان دوباره کشیده می‌شوند.
							if (undoLevels) { renderLevels(); renderAlertPreview(); }
						}
					})
					.catch(function () {
						// Put the switches back rather than leaving the UI claiming
						// something the server never stored.
						if (undo) {
							// فهرست واقعاً برمی‌گردد، نه فقط یک پیام: صفحه نباید
							// انتخابی را نشان بدهد که سرور هرگز ذخیره‌اش نکرد.
							s.currencies = undo;
							renderCurrencies();
							if (tg && tg.showAlert) tg.showAlert("ذخیره‌ی ارزها ناموفق بود.");
						} else if (undoLevels) {
							// سطحِ اهمیت هم مثلِ ارزها برمی‌گردد، نه کلیدِ
							// اشتراک: برگرداندنِ کلیدی که کاربر دست نزده
							// بدتر از خودِ خطاست.
							s.alert_levels = undoLevels;
							renderLevels();
							renderAlertPreview();
							if (tg && tg.showAlert) tg.showAlert("ذخیره‌ی سطحِ اهمیت ناموفق بود.");
						} else {
							s.subscribed = !s.subscribed;
							renderAlerts();
							if (tg && tg.showAlert) tg.showAlert("ذخیره تنظیمات هشدار ناموفق بود.");
						}
					})
					.finally(function () { state.saving = false; });
			}

			// ---------- wiring ----------
			// تبِ اخبار به آخرین بازه‌ای برمی‌گردد که کاربر داشت؛ اگر
			// نداشت، امروز. رفتن به «اخبار» نباید انتخابِ قبلیِ او را دور
			// بریزد.
			document.getElementById("tabNews").addEventListener("click", function () {
				setScope(isNewsScope(state.scope) ? state.scope : state.newsRange);
				storeScope(state.scope);
				haptic("select");
				renderList();
			});

			document.getElementById("newsRange").addEventListener("click", function (ev) {
				var btn = ev.target.closest("button[data-range]");
				if (!btn) return;
				setScope(btn.getAttribute("data-range"));
				storeScope(state.scope);
				haptic("select");
				renderList();
			});

			document.getElementById("tabSettings").addEventListener("click", function () {
				setScope("settings");
				storeScope("settings");
				haptic("select");
				renderCurrencies();
				renderList();
			});

			// The analysis itself is produced by the bot and shared through one
			// cache, so the app never runs a second copy of the prompt that
			// could drift from it.
			document.getElementById("btnExplain").addEventListener("click", function () {
				var btn = this;
				var box = document.getElementById("aiBody");
				btn.disabled = true;
				btn.textContent = "در حال دریافت…";
				haptic();
				call({ action: "explain" })
					.then(function (body) {
						box.hidden = false;
						box.textContent = "";
						if (body.available) {
							box.className = "ai-body";
							box.textContent = body.answer;
							if (body.created_at) {
								var d = new Date(body.created_at);
								if (!isNaN(d.getTime())) {
									box.appendChild(el("span", "ai-stamp",
										"تهیه‌شده در " + fa(d.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" }))));
								}
							}
							btn.textContent = "بروزرسانی تحلیل";
						} else {
							box.className = "ai-body is-empty";
							box.textContent = "تحلیل امروز هنوز ساخته نشده. یک بار از دکمه‌ی «🤖 توضیح AI» داخل ربات استفاده کن، بعد اینجا هم نشان داده می‌شود.";
							btn.textContent = "بررسی دوباره";
						}
					})
					.catch(function () {
						box.hidden = false;
						box.className = "ai-body is-empty";
						box.textContent = "دریافت تحلیل ناموفق بود.";
						btn.textContent = "تلاش دوباره";
					})
					.finally(function () { btn.disabled = false; });
			});

			document.getElementById("tabMarkets").addEventListener("click", function () {
				setScope("markets");
				storeScope("markets");
				haptic("select");
				renderList();
			});

			var searchInput = document.getElementById("searchInput");
			var clearSearch = document.getElementById("btnClearSearch");

			function applyQuery(value) {
				state.query = value;
				clearSearch.hidden = !value;
				if (state.data) renderList();
			}

			searchInput.addEventListener("input", function () {
				applyQuery(this.value);
			});

			clearSearch.addEventListener("click", function () {
				searchInput.value = "";
				applyQuery("");
				haptic("select");
				searchInput.focus();
			});

			document.getElementById("btnRefresh").addEventListener("click", function () {
				if (state.refreshing) return;
				var btn = this;
				state.refreshing = true;
				btn.classList.add("is-busy");
				haptic();
				load().finally(function () {
					state.refreshing = false;
					btn.classList.remove("is-busy");
				});
			});

			var chips = document.querySelectorAll(".chip");
			for (var i = 0; i < chips.length; i++) {
				chips[i].addEventListener("click", function () {
					state.importance = this.getAttribute("data-imp");
					for (var j = 0; j < chips.length; j++) {
						chips[j].setAttribute("aria-pressed", chips[j] === this ? "true" : "false");
					}
					haptic("select");
					renderList();
				});
			}

			document.getElementById("swSubscribed").addEventListener("click", function () {
				if (!state.data || !state.data.subscription) return;
				state.data.subscription.subscribed = !state.data.subscription.subscribed;
				haptic();
				renderAlerts();
				saveSubscription();
			});

			var mBtns = document.querySelectorAll("#minutes button");
			for (var k = 0; k < mBtns.length; k++) {
				mBtns[k].addEventListener("click", function () {
					if (!state.data || !state.data.subscription) return;
					state.data.subscription.alert_minutes = Number(this.getAttribute("data-m"));
					haptic("select");
					renderAlerts();
					saveSubscription();
				});
			}

			// ---------- boot ----------
			// The markets view carries a live clock and second-resolution
			// countdowns, so it ticks every second. The tick only rewrites the
			// digits; a full redraw happens when a market actually opens or
			// closes, which the signature detects.
			// No state.data check: the markets view is computed entirely from the
			// clock, so it must keep running even when the API is unreachable.
			// ساعتِ بنر در هر سه تب می‌زند، پس بیرونِ گیتِ «فقط سشن‌ها»
			// است. بقیه‌ی tickerها فقط برای تبِ سشن‌ها ساخته می‌شوند و
			// هزینه‌شان همان‌جاست؛ این یکی دو textContent در ثانیه است.
			function paintBrandClock() {
				var t = Date.now();
				var el1 = document.getElementById("brandTime");
				var el2 = document.getElementById("brandZone");
				if (el1) el1.textContent = fa(hhmmInZone(t, VIEW(t)));
				if (el2) el2.textContent = viewZone.short || viewName();

				// فهرستِ باز هم باید بزند، وگرنه ساعتِ کنارِ هر منطقه سرِ
				// لحظه‌ی باز شدن یخ می‌زند.
				var sheet = document.getElementById("zoneSheet");
				if (sheet && !sheet.hidden) {
					var opts = sheet.querySelectorAll(".zone-tm");
					for (var i = 0; i < opts.length && i < VIEW_ZONES.length; i++) {
						opts[i].textContent = fa(hhmmInZone(t, zoneFor(VIEW_ZONES[i], t)));
					}
				}
			}

			// ساعتِ بنر، وقتی می‌زنی: انتخابِ منطقه‌ی زمانی.
			//
			// همان VIEW_ZONES‌ای که تبِ سشن‌ها از آن می‌خواند و همان
			// localStorage، پس دو کنترل نمی‌توانند دو منطقه‌ی متفاوت نشان
			// بدهند. اینجا بودنش مهم است: ساعت همان چیزی است که کاربر
			// می‌بیند و می‌خواهد عوضش کند - جای طبیعیِ این کار روی خودِ
			// همان عدد است، نه در تنظیمات.
			function buildZoneSheet() {
				var sheet = document.getElementById("zoneSheet");
				if (!sheet) return;
				sheet.textContent = "";
				var now = Date.now();
				VIEW_ZONES.forEach(function (z) {
					var b = el("button", "zone-opt");
					b.type = "button";
					b.setAttribute("role", "option");
					b.setAttribute("aria-selected", z.key === viewZone.key ? "true" : "false");
					var nm = el("span", "zone-nm", z.name);
					b.appendChild(nm);
					var tm = el("span", "zone-tm", fa(hhmmInZone(now, zoneFor(z, now))));
					b.appendChild(tm);
					b.addEventListener("click", function () {
						haptic("light");
						viewZone = z;
						try { localStorage.setItem(VIEW_KEY, z.key); } catch (e) { /* preference only */ }
						closeZoneSheet();
						// renderList خودش ساعتِ بنر را هم دوباره می‌کشد.
						renderList();
						renderZoneCard();
					});
					sheet.appendChild(b);
				});
			}

			function closeZoneSheet() {
				var sheet = document.getElementById("zoneSheet");
				var btn = document.getElementById("brandClock");
				if (sheet) sheet.hidden = true;
				if (btn) btn.setAttribute("aria-expanded", "false");
			}

			// فهرست زیرِ بنر می‌نشیند، پس وقتی از تنظیمات بازش می‌کنی باید
			// بیاید جلوی چشم - وگرنه کاربر دکمه را می‌زند و ظاهراً هیچ
			// اتفاقی نمی‌افتد.
			function openZoneSheet(scroll) {
				var sheet = document.getElementById("zoneSheet");
				var btn = document.getElementById("brandClock");
				if (!sheet) return;
				haptic("light");
				buildZoneSheet();
				sheet.hidden = false;
				if (btn) btn.setAttribute("aria-expanded", "true");
				if (scroll && sheet.scrollIntoView) {
					try { sheet.scrollIntoView({ block: "center", behavior: "smooth" }); }
					catch (e) { sheet.scrollIntoView(); }
				}
			}

			function wireBrandClock() {
				var btn = document.getElementById("brandClock");
				var sheet = document.getElementById("zoneSheet");
				if (!btn || !sheet) return;
				btn.addEventListener("click", function (e) {
					e.stopPropagation();
					if (sheet.hidden) openZoneSheet(false);
					else closeZoneSheet();
				});
				var card = document.getElementById("zoneCardBtn");
				if (card) {
					card.addEventListener("click", function (e) {
						e.stopPropagation();
						if (sheet.hidden) openZoneSheet(true);
						else closeZoneSheet();
					});
				}
				// زدن جای دیگر می‌بنددش - وگرنه فهرست باز می‌ماند و کاربر
				// باید دقیقاً همان دکمه را دوباره پیدا کند.
				document.addEventListener("click", function (e) {
					if (!sheet.hidden && !sheet.contains(e.target)) closeZoneSheet();
				});
				document.addEventListener("keydown", function (e) {
					if (e.key === "Escape") closeZoneSheet();
				});
			}

			// خطِ زنده‌ی بنر دقیقه‌ای یک بار بازکشیده می‌شود، نه ثانیه‌ای:
			// چیزی که نشان می‌دهد - شمارشِ امروز و خبرِ بعدی - فقط وقتی
			// عوض می‌شود که خبری منتشر شود، و آن روی مرزِ دقیقه می‌افتد.
			var liveMinute = -1;
			var lastViewOffset = tzOffsetMinutes(new Date(), VIEW());

			setInterval(function () {
				var currentOffset = tzOffsetMinutes(new Date(), VIEW());
				if (currentOffset !== lastViewOffset) {
					lastViewOffset = currentOffset;
					renderList(); renderNext(); renderZoneCard();
				}
				paintBrandClock();
				var mn = new Date().getMinutes();
				if (mn !== liveMinute) { liveMinute = mn; renderBrandLive(); }
				if (state.scope !== "markets" || !tickers.length) return;
				var now = new Date();
				if (marketsSignature(now) !== marketsSig) { renderList(); return; }
				var t = now.getTime();
				for (var i = 0; i < tickers.length; i++) tickers[i](t);
			}, 1000);
			paintBrandClock();
			wireBrandClock();
			wireCurrencyShortcuts();
			renderZoneCard();

			if (tg) {
				tg.ready();
				tg.expand();
				applyScheme();
				// A user can flip Telegram's theme while the app is open.
				if (tg.onEvent) {
					try { tg.onEvent("themeChanged", applyScheme); } catch (e) { /* older clients */ }
				}
			}

			// setScope بی‌قید‌و‌شرط صدا زده می‌شود، حتی وقتی چیزی در حافظه
			// نیست.
			//
			// چون کارش فقط انتخابِ تب نیست: جست‌وجو، فیلترِ اهمیت، کارتِ
			// تحلیل و کارتِ هشدار را هم پنهان یا آشکار می‌کند. پیش‌فرض
			// حالا «سشن‌ها»ست و هیچ‌کدام از آن‌ها در نمای سشن معنی ندارند -
			// پس بدونِ این فراخوانی، کاربری که تازه اپ را باز می‌کرد یک
			// نوارِ جست‌وجو و سه فیلترِ خبر بالای ساعتِ بازارها می‌دید.
			//
			// بیرون از شرطِ تلگرام هم هست: آن صفحه‌ی خطا همین تب‌ها را
			// نشان می‌دهد و نباید حالتِ ناجورِ خودش را داشته باشد.
			setScope(readStoredScope() || state.scope);

			document.getElementById("membershipRetry").addEventListener("click", load);
			document.addEventListener("visibilitychange", function () {
				if (!document.hidden && tg && tg.initData) {
					lockForMembership({ publicMessage: "در حال بررسی دوبارهٔ عضویت…" });
					load();
				}
			});
			setInterval(function () {
				if (!document.hidden && state.membershipVerified) call({ action: "membership" }).catch(function () {});
			}, 30000);

			if (!tg || !tg.initData) {
				// Opened outside Telegram: there is no identity to verify, so say
				// so plainly instead of failing with a signature error.
				lockForMembership({ publicMessage: "این صفحه باید از داخل ربات تلگرام باز بشه." });
				showError("این صفحه باید از داخل ربات تلگرام باز بشه.", false);
				document.getElementById("riskPill").hidden = true;
			} else {
				load();
			}
		})();
