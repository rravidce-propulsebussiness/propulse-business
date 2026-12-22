'use strict';
const crypto=require('node:crypto');
const pool=require('../config/database');
const {getMarketplacePage}=require('./leadMarketplaceService');
const PROJECT='propulse-business-os', PACKAGE='online.propulsetechnologies.professionals';
const OAUTH='https://oauth2.googleapis.com/token';
const FCM='https://fcm.googleapis.com/v1/projects/'+PROJECT+'/messages:send';
const TEST=/not\s+for\s+sale|test\s+only|test\s+lead\s+capture/i;
let cached=null;
function credentials(){
  try{const c=JSON.parse(process.env.PROPULSE_ANDROID_FCM_SERVICE_ACCOUNT_JSON||'null');if(c?.type==='service_account'&&c.project_id===PROJECT&&typeof c.client_email==='string'&&typeof c.private_key==='string')return c;}catch{}
  return null;
}
function validDevice({deviceId,token,packageName}={}){
 return packageName===PACKAGE&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(deviceId||''))&&typeof token==='string'&&token.length>=30&&token.length<=4096&&/^[A-Za-z0-9_:.\-]+$/.test(token);
}
async function register(user,body){
 if(user?.role!=='business'||String(user.id)!==body?.userId||!validDevice(body))return false;
 const {deviceId,token}=body;
 await pool.query(
  `INSERT INTO android_push_devices(device_id,user_id,auth_version,fcm_token,event_cursor)
   VALUES($1,$2,$3,$4,COALESCE((SELECT version FROM mobile_stream_heads WHERE stream='leads'),0))
   ON CONFLICT(device_id) DO UPDATE SET user_id=EXCLUDED.user_id,auth_version=EXCLUDED.auth_version,
   fcm_token=EXCLUDED.fcm_token,last_seen_at=CURRENT_TIMESTAMP,
   event_cursor=CASE WHEN android_push_devices.user_id<>EXCLUDED.user_id OR android_push_devices.auth_version<>EXCLUDED.auth_version THEN EXCLUDED.event_cursor ELSE android_push_devices.event_cursor END,
   cursor_at=CASE WHEN android_push_devices.user_id<>EXCLUDED.user_id OR android_push_devices.auth_version<>EXCLUDED.auth_version THEN CURRENT_TIMESTAMP ELSE android_push_devices.cursor_at END`,
  [deviceId,user.id,Number(user.auth_version||0),token]);
 return true;
}
function eligible(lead,cursor,now){
 const t=new Date(lead?.created_at||'').getTime();
 return Number.isFinite(t)&&t>cursor&&t>now-24*60*60*1000&&t<=now&&Number(lead.buyer_slots_remaining??1)>0&&lead.status==='available'&&!lead.is_purchased&&!(lead.is_exclusive&&!lead.exclusive_can_buy)&&!TEST.test([lead.customer_name,lead.requirement,lead.title,lead.custom_fields?.['Meta Form']].join(' '));
}
function config(user){
 const key=String(process.env.PROPULSE_ANDROID_FIREBASE_API_KEY||'').trim();
 return {userId:String(user.id),senderConfigured:Boolean(credentials()),apiKey:/^AIza[A-Za-z0-9_-]{35}$/.test(key)?key:null};
}
function owned(user,deviceId){
 return user?.role==='business'&&typeof deviceId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(deviceId);
}
async function remove(user,deviceId){
 if(!owned(user,deviceId))return false;
 await pool.query('DELETE FROM android_push_devices WHERE device_id=$1 AND user_id=$2 AND auth_version=$3',[deviceId,user.id,user.auth_version]);
 return true;
}
function outbound(row,ids,kind='new_lead'){
 const data={kind,userId:String(row.user_id),deviceId:row.device_id};
 if(kind==='new_lead'){data.count=String(ids.length);data.leadIds=ids.join(',');}
 return {message:{token:row.fcm_token,data,android:{priority:'HIGH',ttl:kind==='test'?'60s':'3600s',restrictedPackageName:PACKAGE}}};
}
async function deliver(row,auth,payload){
 const r=await fetch(FCM,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(r.ok)return true;
 const d=await r.json().catch(()=>({}));const code=d.error?.details?.find(v=>v.errorCode)?.errorCode;
 if(code==='UNREGISTERED'){
   await pool.query('DELETE FROM android_push_devices WHERE device_id=$1 AND fcm_token=$2',[row.device_id,row.fcm_token]);
   return false;
 }
 if(r.status===401)cached=null;
 throw new Error('FCM delivery failed');
}
async function testDevice(user,deviceId){
 if(!owned(user,deviceId))return false;
 const c=credentials();if(!c)throw new Error('Sender unavailable');
 const row=(await pool.query(`SELECT d.device_id,d.user_id,d.fcm_token FROM android_push_devices d
   WHERE d.device_id=$1 AND d.user_id=$2 AND d.auth_version=$3`,[deviceId,user.id,user.auth_version])).rows[0];
 if(!row||String(row.user_id)!==String(user.id)||row.device_id!==deviceId)return false;
 return deliver(row,await accessToken(c),outbound(row,[],'test'));
}
async function accessToken(c){
 if(cached&&cached.until>Date.now()+60000)return cached.value;
 const iat=Math.floor(Date.now()/1000);
 const p=[{alg:'RS256',typ:'JWT'},{iss:c.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:OAUTH,iat,exp:iat+3600}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
 const assertion=p+'.'+crypto.sign('RSA-SHA256',Buffer.from(p),c.private_key).toString('base64url');
 const result=await fetch(OAUTH,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw new Error('FCM authorization failed');
 const d=await result.json();if(typeof d.access_token!=='string')throw new Error('FCM authorization failed');
 cached={value:d.access_token,until:Date.now()+Math.min(3600,Number(d.expires_in)||3600)*1000};return cached.value;
}
async function processAndroidPush({limit=40}={}){
 const c=credentials();if(!c)return {configured:false,sent:0,failed:0};
 let authPromise;
 const rows=(await pool.query(`SELECT d.device_id,d.user_id,d.fcm_token,d.auth_version,d.cursor_at,d.event_cursor,CURRENT_TIMESTAMP AS scan_at
    FROM android_push_devices d JOIN users u ON u.id=d.user_id
    WHERE u.role='business' AND u.is_active=TRUE AND u.auth_version=d.auth_version
      AND d.last_seen_at>NOW()-INTERVAL '7 days'
      AND d.last_scan_at<NOW()-INTERVAL '4 seconds'
      AND (EXISTS (SELECT 1 FROM mobile_changes WHERE stream='leads' AND version>COALESCE(d.event_cursor,0))
        OR (d.event_cursor IS NULL AND EXISTS (SELECT 1 FROM leads l WHERE l.status='available'
        AND l.created_at>d.cursor_at AND l.created_at>NOW()-INTERVAL '24 hours'
        AND l.created_at<=NOW())))
    ORDER BY d.last_scan_at,d.device_id LIMIT $1`,[Math.max(1,Math.min(100,Number(limit)||40))])).rows;
 let sent=0,failed=0;
 let next=0;
 async function worker(){
 while(next<rows.length){
  const row=rows[next++];
  try{
   // Reuse the same authenticated marketplace eligibility, capacity, and profile matching.
   const now=row.scan_at?new Date(row.scan_at).getTime():Date.now(),cursor=new Date(row.cursor_at).getTime();
   const events=(await pool.query(`SELECT record_id::text AS id, version::text AS seq
     FROM mobile_changes WHERE stream='leads' AND version>$1 ORDER BY version LIMIT 40`,[row.event_cursor||0])).rows;
   // An empty page can occur on a concurrent scan. Only legacy rows need a timestamp fallback.
   if(!events.length && row.event_cursor!=null)continue;
   const notificationIds=events.length?events.map(e=>e.id):undefined;
   const result=await getMarketplacePage({userId:row.user_id,role:'business',status:'available',page:1,limit:50},notificationIds);
   if(!Array.isArray(result?.items)||result.degraded||result.unavailable)throw new Error('Incomplete marketplace read');
   const leads=result.items.filter(l=>eligible(l,events.length?0:cursor,Date.now()));
   if(leads.length){
    const ids=[...new Set(leads.map(l=>String(l.id)).filter(id=>/^[1-9][0-9]{0,18}$/.test(id)))];
    if(!ids.length)throw new Error('Missing lead identifiers');
    if(!authPromise)authPromise=accessToken(c);
    const auth=await authPromise;
    if(!await deliver(row,auth,outbound(row,ids)))continue;
    sent++;
   }
   // Advance only after a successful marketplace read and successful send if needed.
   await pool.query(`UPDATE android_push_devices SET cursor_at=GREATEST(cursor_at,to_timestamp($1/1000.0)),last_scan_at=NOW(),event_cursor=GREATEST(COALESCE(event_cursor,0),$6::bigint)
     WHERE device_id=$2 AND user_id=$3 AND auth_version=$4 AND fcm_token=$5`,[now,row.device_id,row.user_id,row.auth_version,row.fcm_token,events.at(-1)?.seq||0]);
  }catch(e){
   failed++;await pool.query('UPDATE android_push_devices SET last_scan_at=NOW() WHERE device_id=$1 AND fcm_token=$2',[row.device_id,row.fcm_token]);
  }
 }
 }
 await Promise.all(Array.from({length:Math.min(4,rows.length)},worker));
 return {configured:true,sent,failed};
}
module.exports={senderConfigured:()=>Boolean(credentials()),validDevice,register,eligible,outbound,processAndroidPush,config,remove,testDevice};
