import { sourceUrl } from "./guide.js";
import { catalog } from "./manifest.js";
export const sources = new Map(catalog.map(row=>[row[0],row]));
export const siteLink = id => sources.get(id)?.[2];
const plain = s => s.replace(/<!--[\s\S]*?-->/g,"").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,"")
  .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|pre|section|tr)>/gi,"\n")
  .replace(/<[^>]+>/g,"").replace(/&nbsp;/g," ").replace(/&quot;/g,'"').replace(/&#39;/g,"'")
  .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&").replace(/[ \t]+\n/g,"\n")
  .replace(/\n{3,}/g,"\n\n").trim();

export function article(html,link) {
  const part = html.split("<x-main>").at(-1)?.split("</x-main>")[0];
  if (!part) throw Error("article");
  const links = [...part.matchAll(/<(?:img|video|a)\b[^>]*?\b(?:src|href)="([^"]+)"/g)]
    .map(m=>new URL(m[1],link)).filter(u=>u.protocol==="https:" && ["spotplayer.ir","app.spotplayer.ir","panel.spotplayer.ir"].includes(u.hostname));
  return [plain(part),link,...new Set(links.map(String))].filter(Boolean).join("\n\n");
}

export function extract(html,origin,kind,index) {
  if (!html.includes('data-post="spotplayeruserguide/'+origin+'"') || !html.includes('data-peer="c1685729859_'))
    throw Error("identity");
  const raw=html.match(/class="tgme_widget_message_text js-message_text" dir="auto">([\s\S]*?)<\/div>/)?.[1]||"";
  const urls = kind==="photo" ? [...html.matchAll(/tgme_widget_message_photo_wrap[^>]*?background-image:url\('([^']+)'/g)] :
    [...html.matchAll(/<(?:video|audio) [^>]*?src="([^"]+)"/g)];
  return {body:index ? "" : plain(raw), media:urls[index]?.[1].replaceAll("&amp;","&")};
}

export async function hash(bytes) {
  const data = typeof bytes==="string" ? new TextEncoder().encode(bytes) : bytes;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)), b=>b.toString(16).padStart(2,"0")).join("");
}

async function download(url,limit) {
  const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(22000)});
  if (!res.ok || !res.body || Number(res.headers.get("content-length"))>limit) throw Error("fetch");
  const data = new Uint8Array(limit);
  let length=0;
  for await (const chunk of res.body) {
    if (chunk.length+length>limit) throw Error("size");
    data.set(chunk,length);
    length+=chunk.length;
  }
  return data.subarray(0,length);
}

const formats = {photo:["image/jpeg","jpg"],video:["video/mp4","mp4"],voice:["audio/ogg","ogg"]};
export async function loadSource(id) {
  const row=sources.get(id);
  if (!row) throw Error("unknown");
  const [,kind,origin,index,digest,bytes,fileHash]=row;
  const link=id>0 ? sourceUrl+id : origin;
  let media,body;
  if (id>0) {
    const html = new TextDecoder().decode(await download(sourceUrl+origin+"?embed=1&mode=tme",160000));
    ({media,body}=extract(html,origin,kind,index));
    if (media && !/^https:\/\/cdn\d+\.telesco\.pe\/file\//.test(media)) throw Error("media_url");
  } else if (kind==="document") {
    body=article(new TextDecoder().decode(await download(link,300000)),link);
  } else {
    media=index;
    body=digest;
  }
  if ((id>0 || kind==="document") && await hash(body)!==digest) throw Error("text_changed");
  const attribution="منبع آموزش اسپات‌پلیر\n"+link;
  if (kind==="document") {
    return {kind,body,caption:index+"\n"+attribution,filename:"spotplayer-"+(-id)+".txt",
      file:new Blob([body],{type:"text/plain;charset=utf-8"})};
  }
  const description=id===186 ? "آموزش راه‌اندازی اسپات‌پلیر روی iOS در تلگرام" : body;
  let caption=[description,attribution].filter(Boolean).join("\n\n");
  if (kind==="text") return {kind,body,caption};
  if (caption.length>1024) caption=description.slice(0,945)+"…\n"+attribution;
  if (!media || !formats[kind] || bytes>32000000) throw Error("media_url");
  const data=await download(media,bytes);
  if (data.length!==bytes || await hash(data)!==fileHash) throw Error("media_changed");
  const [type,ext]=formats[kind];
  return {kind,body,caption,file:new Blob([data],{type}),filename:"spotplayer-"+Math.abs(id)+"."+ext};
}
