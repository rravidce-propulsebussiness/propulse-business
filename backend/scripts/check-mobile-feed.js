'use strict';
// Run only on an isolated, migrated database with seed-release-e2e fixtures.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
if(process.env.NODE_ENV!=='test'||!/^postgres(ql)?:\/\/[^/]*@127\.0\.0\.1:/.test(process.env.DATABASE_URL||''))
  throw Error('Requires local test database');
const db=require('../src/config/database');
async function check(){
 const client=await db.connect();
 const query=client.query.bind(client);
 try{
  await query('BEGIN');
  db.query=query;
  const {feed}=require('../src/services/mobileChanges');
  const push=require('../src/services/androidPushService');
  const [user]=(await query("SELECT id,role,auth_version FROM users WHERE email='e2e-business@propulse.test'")).rows;
  const [partner]=(await query("SELECT id,role FROM users WHERE email='e2e-partner@propulse.test'")).rows;
  const id=(await query(`INSERT INTO notifications(user_id,type,category,title,message)
    SELECT $1,'test','system','fixture','fixture' FROM generate_series(1,110) RETURNING id`,[user.id])).rows[0].id;
  const first=await feed(user,'0');
  assert.equal(first.changes.length,100);
  assert.equal(first.more,true);
  const next=await feed(user,first.changes.at(-1).version);
  assert.ok(next.changes.length>=10);
  assert.ok(!(await feed(partner,'0')).changes.some(row=>row.id===id));
  await assert.rejects(feed(user,'-1'),RangeError);
  await query('UPDATE notifications SET read_at=NOW() WHERE id=$1',[id]);
  const update=await feed(user,next.changes.at(-1).version);
  assert.ok(update.changes[0].read_at);
  await query('DELETE FROM notifications WHERE id=$1',[id]);
  const removal=await feed(user,update.changes[0].version);
  assert.ok(removal.changes[0].deleted&&!removal.changes[0].message);
  console.log('PASS scoped pagination, invalid cursor, read event and tombstone');
  await query(`INSERT INTO notifications(user_id,type,category,title,message)
     SELECT $1,'bench','system','Synthetic','Synthetic' FROM generate_series(1,5000)`,[user.id]);
  const timings=[];
  let cursor=removal.changes[0].version,seen=0;
  for(let i=0;i<50;i++){
    const t=performance.now();
    const page=await feed(user,cursor);
    timings.push(performance.now()-t);
    assert.equal(page.more,i<49);
    for(const row of page.changes){
      assert.ok(BigInt(row.version)>BigInt(cursor));
      cursor=row.version;
      seen++;
    }
  }
  assert.equal(seen,5000);
  timings.sort((a,b)=>a-b);
  console.log('PASS 5000 notifications, 50 ordered pages. Local feed p50 %s ms, p95 %s ms',
    timings[24].toFixed(2),timings[47].toFixed(2));
  const deviceId=crypto.randomUUID();
  assert.ok(await push.register(user,{deviceId,token:'A'.repeat(64),userId:String(user.id),packageName:'online.propulsetechnologies.professionals'}));
  await query(`INSERT INTO leads(industry_id,service_id,state_id,city_id,customer_name,customer_phone,requirement,source,status,created_by,lead_type,buyer_capacity,custom_fields,pricing,access_strategy)
    SELECT industry_id,service_id,state_id,city_id,'Fixture '||i, (9100000000+i)::text,'Synthetic '||i,'e2e_release','available',created_by,lead_type,buyer_capacity,custom_fields,pricing,access_strategy
    FROM (SELECT * FROM leads WHERE source='e2e_release' LIMIT 1) l CROSS JOIN generate_series(1,91) i`);
  const key=crypto.generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'});
  process.env.PROPULSE_ANDROID_FCM_SERVICE_ACCOUNT_JSON=JSON.stringify({type:'service_account',project_id:'propulse-business-os',client_email:'fixture@example.org',private_key:key});
  const calls=[];
  global.fetch=async(url,opts)=>{
    if(url.includes('oauth2.'))return {ok:true,json:async()=>({access_token:'fixture'})};
    const {data}=JSON.parse(opts.body).message;
    assert.equal(data.deviceId,deviceId);
    assert.deepEqual(Object.keys(data).sort(),['count','deviceId','kind','leadIds','userId']);
    calls.push(data.leadIds.split(','));
    return {ok:true};
  };
  for(let i=0;i<4;i++){
    await query("UPDATE android_push_devices SET last_scan_at=NOW()-interval '1 minute' WHERE device_id=$1",[deviceId]);
    const result=await push.processAndroidPush();
    assert.equal(result.failed,0);
  }
  assert.deepEqual(calls.map(x=>x.length),[40,40,11]);
  assert.equal(new Set(calls.flat()).size,91);
  console.log('PASS 91 arrivals, 3 batches, no replay on fourth sweep, privacy-safe mock Firebase payloads');
 }finally{await query('ROLLBACK');client.release();}
}
check().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>db.end());
