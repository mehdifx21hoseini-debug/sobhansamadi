import { sourceUrl } from "./guide.js";

// SHA-256 of the reviewed public Telegram media and plain-text captions.
// A changed embed, album order or edit must be reviewed before publication.
const samples = new Map([
  [120, {kind:"photo", bytes:14995, type:"image/jpeg", filename:"ssl.jpg",
    media:"2f4ce2c42fa7669ef825e67936c8519e1b7a3e55cfc28c9bb2f9cb1ec6fb6272",
    body:"f2f1b5ff1e44daed30de0947a704a9f5f1ed9002996b580b01803f3ca97bb024"}],
  [188, {kind:"text",body:"3633c08257a567bebfac9072276fdeea34c6874436ecd43746485167f381a636"}],
  [189, {kind:"video",bytes:5025185,type:"video/mp4",filename:"anydesk.mp4",
    media:"552ce1a0b099ac5c2af5bf89afb89c3c2b017c37159c62eab4dc6b23689c453e"}],
]);

async function matches(data, digest) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, b => b.toString(16).padStart(2,"0")).join("") === digest;
}

async function download(url, limit) {
  const res = await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(30000)});
  if (!res.ok || !res.body || Number(res.headers.get("content-length")) > limit) throw Error("fetch");
  const buffer = new Uint8Array(limit);
  let length = 0;
  for await (const chunk of res.body) {
    buffer.set(chunk,length);
    length += chunk.byteLength;
  }
  return buffer.subarray(0,length);
}

export async function reviewedSample(id) {
  const sample = samples.get(id);
  if (!sample) throw Error("unknown");
  const link = sourceUrl + id;
  const html = new TextDecoder().decode(await download(link+"?embed=1&mode=tme",128*1024));
  if (!html.includes('data-post="spotplayeruserguide/'+id+'"') ||
      !html.includes('data-peer="c1685729859_')) throw Error("identity");
  const raw = html.match(/class="tgme_widget_message_text js-message_text" dir="auto">([\s\S]*?)<\/div>/)?.[1] || "";
  const body = raw.replace(/<br\s*\/?>/gi,"\n").replace(/<[^>]+>/g,"").replaceAll("&amp;","&");
  if (sample.body ? !await matches(new TextEncoder().encode(body),sample.body) : body)
    throw Error("text_changed");
  const caption = [body, "منبع آموزش اسپات‌پلیر\n"+link].filter(Boolean).join("\n\n");
  if (sample.kind==="text") return {kind:"text",caption};
  const media = sample.kind==="photo"
    ? html.match(/js-message_photo"[^>]*?background-image:url\('([^']+)'/)?.[1]
    : html.match(/<video src="([^"]+)"/)?.[1];
  if (!/^https:\/\/cdn\d+\.telesco\.pe\/file\//.test(media)) throw Error("media_url");
  const data = await download(media.replaceAll("&amp;","&"),sample.bytes);
  if (data.length!==sample.bytes || !await matches(data,sample.media)) throw Error("media_changed");
  return {kind:sample.kind,caption,file:new Blob([data],{type:sample.type}),filename:sample.filename};
}
