const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'});
const timeFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hour12:false});
export function businessDate(now=new Date()) {
  return dateFormatter.format(now);
}
export function businessTime(now=new Date()) {
  return timeFormatter.format(now);
}
export function dayOffsetFrom(day,offset) {
  const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);
}
export function digestWindow(now=new Date(),date=businessDate(now)) {
  const today=businessDate(now),time=businessTime(now);
  if(date!==today)return{allowed:false,reason:'expired-date',date,today};
  if(time<'07:30')return{allowed:false,reason:'not-open',date,today};
  if(time>='10:00')return{allowed:false,reason:'expired-window',date,today};
  return{allowed:true,date,today};
}
