'use strict';
const pool=require('../config/database');
async function feed(user,after){
  if(!/^(0|[1-9]\d{0,17})$/.test(after))throw new RangeError('Invalid cursor');
  const result=await pool.query(`WITH page AS MATERIALIZED (
      SELECT version,record_id,deleted FROM mobile_changes
      WHERE stream=$2 AND version>$3 ORDER BY version LIMIT 101
    )
    SELECT c.version::text AS version,c.record_id::text AS id,
    (c.deleted OR n.id IS NULL) AS deleted,n.category,n.title,n.message,n.created_at,n.read_at,n.severity,n.action_url
    FROM page c LEFT JOIN LATERAL (
      SELECT category,title,message,created_at,read_at,severity,action_url,id
      FROM notifications WHERE id=c.record_id AND user_id=$1 LIMIT 1
    ) n ON TRUE
    ORDER BY c.version`,
    [user.id,'notifications:'+user.id,after]);
  return {owner:user.role+':'+user.id,changes:result.rows.slice(0,100),more:result.rows.length>100};
}
module.exports={feed};
