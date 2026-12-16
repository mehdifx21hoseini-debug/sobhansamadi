export async function supportCaseReference(ticketId){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(ticketId)));
  return 'SUP-'+Array.from(new Uint8Array(hash).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('');
}

export function privateQuestion(ticket){
  let text=String(ticket.message || 'متن سؤال در پرونده ثبت نشده است.');
  // Never expose the Telegram route or internally generated IDs in the card.
  text=text.replace(/TCK-SUP-[1-9]\d*-\d+/g,'[پروندهٔ مرتبط]');
  const id=String(ticket.telegram_user_id||'');
  if(id)text=text.replaceAll(id,'[شناسهٔ خصوصی]');
  const username=String(ticket.telegram_username||'').replace(/^@/,'');
  if(username){
    const escaped=username.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    text=text.replace(new RegExp('(?:https?:\\/\\/)?t\\.me\\/'+escaped+'\\b|@'+escaped+'\\b','gi'),'[شناسهٔ خصوصی]');
  }
  return text;
}

export async function supportCardParts(ticket,{heading='📩 پیام جدید برای پشتیبانی',waitMinutes,canReply=false}={}){
  const reference=await supportCaseReference(ticket.ticket_id);
  const name=privateQuestion({...ticket,message:[ticket.first_name,ticket.last_name].filter(Boolean).join(' ').slice(0,100)||'دانشجو'});
  const chunks=[];let current='';
  for(const char of privateQuestion(ticket)){
    if(current.length+char.length>3000){chunks.push(current);current='';}
    current+=char;
  }
  if(current)chunks.push(current);
  if(!chunks.length)chunks.push('متن سؤال ثبت نشده است.');
  return chunks.map((chunk,i)=>[
    heading,name,'پرونده: '+reference,
    Number.isFinite(waitMinutes)?'زمان انتظار: '+waitMinutes+' دقیقه':null,
    chunks.length>1?'بخش '+(i+1)+' از '+chunks.length:null,
    '',i?'ادامهٔ سؤال دانشجو:':'سؤال دانشجو:',chunk,'',
    i<chunks.length-1?'ادامهٔ سؤال در پیام بعدی است.':
      canReply?'پاسخ را با دکمهٔ زیر یا Reply روی همین پیام، از طریق ربات بفرستید.':'این پیام فقط جهت مشاهده و پیگیری گزارش است.',
  ].filter(x=>x!==null).join('\n'));
}

export const supportReplyKeyboard=key=>({inline_keyboard:[[{text:'✍️ پاسخ به همین سؤال',callback_data:'SUPREPLY:'+key}]]});
