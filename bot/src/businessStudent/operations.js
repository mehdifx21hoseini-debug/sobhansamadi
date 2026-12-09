import {telegram} from './access.js';
import {ARCHIVE_REQUIRED_UPDATES,ensureArchiveUpdates} from '../studentImport/archiveOperations.js';
export async function businessStudentStatus(env,{apply=false}={}){
 const me=await telegram(env,'getMe',{}),webhook=await telegram(env,'getWebhookInfo',{});
 const businessTypes=ARCHIVE_REQUIRED_UPDATES.filter(type=>type.includes('business'));
 const allowed=webhook.result?.allowed_updates;
 const status={ok:me.ok&&webhook.ok,implemented:true,canConnectToBusiness:me.result?.can_connect_to_business===true,businessUpdatesAllowed:webhook.ok&&(!allowed?.length||businessTypes.every(type=>allowed.includes(type))),telegramMessagesSent:0};
 if(apply)status.webhook=await ensureArchiveUpdates(env);
 return status;
}
