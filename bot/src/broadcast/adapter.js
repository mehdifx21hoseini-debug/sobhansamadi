// The execution context comes from Cloudflare, never from Telegram JSON.
export const EXECUTION = Symbol('broadcast execution context');
export function telegramAdapter(request,execution) {
  let resolve;
  return {
    update: request.json().then(update=>{update[EXECUTION]=execution;return update;}),
    header: request.headers.get('x-telegram-bot-api-secret-token')||undefined,
    end: ()=>resolve(new Response('',{status:200})),
    respond: body=>resolve(new Response(body,{status:200,headers:{'Content-Type':'application/json'}})),
    unauthorized: ()=>resolve(new Response('unauthorized',{status:401})),
    handlerReturn: new Promise(r=>{resolve=r;}),
  };
}
