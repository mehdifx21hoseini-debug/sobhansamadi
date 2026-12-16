// Keep the old shortcut working for saved messages and forwarded commands.
// Only the command prefix is discarded. A question after it still needs an answer.
export function supportText(text) {
  const raw = String(text ?? '').trim();
  const question = raw.replace(/^\/support(?:@[a-z0-9_]+)?(?=$|[\s:،؟?!.,])(?:[\s:،؟?!.,]*)/i, '');
  return {
    shortcut: raw !== question,
    question,
    empty: !question || /^(?:پشتیبان[یي]?|اپراتور|support|س[ؤو]ال دارم|سلام|سلام وقت بخیر)[\s؟?!،.]*$/i.test(question),
  };
}

export function bareSupport(text) {
  const entry = supportText(text);
  return entry.shortcut && entry.empty;
}
