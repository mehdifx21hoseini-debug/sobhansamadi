// Keep the old shortcut working for saved messages and forwarded commands.
// Only the command prefix is discarded. A question after it still needs an answer.
export function supportText(text) {
  const raw = String(text ?? '').trim();
  const question = raw.replace(/^\/support(?:@[a-z0-9_]+)?(?=$|[\s:،؟?!.,])(?:[\s:،؟?!.,]*)/i, '');
  const greeting = question.replace(/[\s\u200c،,.!؟?🌹🙏👋❤️]+/gu, ' ').trim();
  const greetingOnly = /^(?:سلام|درود)(?: علیکم)?(?: (?:استاد|بزرگوار))?(?: (?:وقت(?:تون| شما)? بخیر|صبح بخیر|عصر بخیر|شب بخیر))?$/.test(greeting);
  return {
    shortcut: raw !== question,
    question,
    empty: !question || greetingOnly || /^(?:پشتیبان[یي]?|اپراتور|support|س[ؤو]ال دارم)[\s؟?!،.]*$/i.test(question),
  };
}

export function bareSupport(text) {
  const entry = supportText(text);
  return entry.shortcut && entry.empty;
}
