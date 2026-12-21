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
 if(user?.role!=='business'||!validDevice(body))return false;
 const {deviceId,token}=body;
 await pool.query(
  `INSERT INTO android_push_devices(device_id,user_id,auth_version,fcm_token)
   VALUES($1,$2,$3,$4)
   ON CONFLICT(device_id) DO UPDATE SET user_id=EXCLUDED.user_id,auth_version=EXCLUDED.auth_version,
   fcm_token=EXCLUDED.fcm_token,last_seen_at=CURRENT_TIMESTAMP,
   cursor_at=CASE WHEN android_push_devices.user_id<>EXCLUDED.user_id OR android_push_devices.auth_version<>EXCLUDED.auth_version THEN CURRENT_TIMESTAMP ELSE android_push_devices.cursor_at END`,
  [deviceId,user.id,Number(user.auth_version||0),token]);
 return true;
}
function eligible(lead,cursor,now){
 const t=Date.parse(lead?.created_at||'');
 return Number.isFinite(t)&&t>cursor&&t>now-24*60*60*1000&&t<=now+300000&&lead.status==='available'&&!lead.is_purchased&&!(lead.is_exclusive&&!lead.exclusive_can_buy)&&!TEST.test([lead.customer_name,lead.requirement,lead.title,lead.custom_fields?.['Meta Form']].join(' '));
}
function outbound(row,count){
 return {message:{token:row.fcm_token,data:{kind:'new_lead',userId:String(row.user_id),count:String(count)},android:{priority:'HIGH',ttl:'3600s',restricted_package_name:PACKAGE,collapse_key:'pp_new_lead'}}};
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
 const auth=await accessToken(c);
 const rows=(await pool.query(`SELECT d.device_id,d.user_id,d.fcm_token,d.auth_version,d.cursor_at
    FROM android_push_devices d JOIN users u ON u.id=d.user_id
    WHERE u.role='business' AND u.is_active=TRUE AND u.auth_version=d.auth_version
      AND d.last_seen_at>NOW()-INTERVAL '7 days'
      AND d.last_scan_at<NOW()-INTERVAL '30 seconds'
    ORDER BY d.last_scan_at,d.device_id LIMIT $1`,[Math.max(1,Math.min(100,Number(limit)||40))])).rows;
 let sent=0,failed=0;
 for(const row of rows){
  try{
   // Reuse the same authenticated marketplace eligibility, capacity, and profile matching.
   const now=Date.now(),cursor=new Date(row.cursor_at).getTime();
   const result=await getMarketplacePage({userId:row.user_id,role:'business',status:'available',page:1,limit:50});
   const leads=Array.isArray(result?.items)?result.items.filter(l=>eligible(l,cursor,now)):[];
   if(leads.length){
    const r=await fetch(FCM,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(outbound(row,leads.length)),redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!r.ok){
      const d=await r.json().catch(()=>({}));const code=d.error?.details?.find(v=>v.errorCode)?.errorCode;
      if(code==='UNREGISTERED'){await pool.query('DELETE FROM android_push_devices WHERE device_id=$1 AND fcm_token=$2',[row.device_id,row.fcm_token]);continue}
      if(r.status===401)cached=null;
      throw new Error('FCM delivery failed');
    }
    sent++;
   }
   // Advance only after a successful marketplace read and successful send if needed.
   await pool.query(`UPDATE android_push_devices SET cursor_at=GREATEST(cursor_at,to_timestamp($1/1000.0)),last_scan_at=NOW()
     WHERE device_id=$2 AND user_id=$3 AND auth_version=$4 AND fcm_token=$5`,[now,row.device_id,row.user_id,row.auth_version,row.fcm_token]);
  }catch(e){
   failed++;await pool.query('UPDATE android_push_devices SET last_scan_at=NOW() WHERE device_id=$1 AND fcm_token=$2',[row.device_id,row.fcm_token]);
  }
 }
 return {configured:true,sent,failed};
}
module.exports={validDevice,register,eligible,outbound,processAndroidPush};
