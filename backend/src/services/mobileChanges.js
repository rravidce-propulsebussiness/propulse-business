'use strict';
const pool=require('../config/database');
async function feed(user,after){
  if(!/^(0|[1-9]\d{0,17})$/.test(after))throw new RangeError('Invalid cursor');
  const result=await pool.query(`SELECT c.version::text AS version,c.record_id::text AS id,
    (c.deleted OR n.id IS NULL) AS deleted,n.category,n.title,n.message,n.created_at,n.read_at,n.severity,n.action_url
    FROM mobile_changes c LEFT JOIN notifications n ON n.id=c.record_id AND n.user_id=$1
    WHERE c.stream=$2 AND c.version>$3 ORDER BY c.version LIMIT 101`,
    [user.id,'notifications:'+user.id,after]);
  return {owner:user.role+':'+user.id,changes:result.rows.slice(0,100),more:result.rows.length>100};
}
module.exports={feed};
