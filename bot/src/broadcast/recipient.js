import { memberFetch } from '../channelMembership.js';

export async function inspectChat(env,chatId) {
  try {
    const response=await memberFetch(env,`https://api.telegram.org/bot${env.BOT_TOKEN}/getChat`,{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify({chat_id:chatId}),
    });
    const body=await response.json();
    return body.ok?{ok:true,type:body.result?.type}:{ok:false,error_code:body.error_code||response.status,description:String(body.description||'').slice(0,240),retry_after:Number(body.parameters?.retry_after)||0};
  } catch {return{ok:false,error_code:503,unavailable:true};}
}
export function destinationUnavailable(result) {
  return !result.ok && [400,403].includes(result.error_code) && /chat not found|peer_id_invalid|user not found|user is deactivated|bot was blocked|can.t initiate conversation/i.test(result.description||'');
}
