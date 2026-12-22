const router=require('express').Router();
require('../utils/numericRouteParams').numericRouteParams(router,'id');
const auth=require('../middleware/authMiddleware');
const c=require('../controllers/notificationController');
const rateLimit=require('../middleware/rateLimitMiddleware');
const writeLimit=rateLimit({windowMs:60*1000,max:60});
router.use(auth);
router.get('/',c.list);
const testLimit=rateLimit({windowMs:60*1000,max:3});
const push=require('../services/androidPushService');
function professional(req,res,next){
  res.setHeader('Cache-Control','no-store');
  if(req.user?.role!=='business')return res.status(403).json({error:'Professionals only'});
  next();
}
router.get('/android-device/config',professional,(req,res)=>res.json(push.config(req.user)));
router.post('/android-device',professional,writeLimit,async(req,res)=>{
  try{
    if(!push.config(req.user).senderConfigured)return res.status(503).json({error:'Push sender unavailable'});
    if(!await push.register(req.user,req.body||{}))return res.status(400).json({error:'Invalid Android registration'});
    return res.json({registered:true,userId:String(req.user.id)});
  }catch{return res.status(503).json({error:'Device registration temporarily unavailable'});}
});
router.post('/android-device/remove',professional,writeLimit,async(req,res)=>{
  try{return res.json({removed:await push.remove(req.user,req.body?.deviceId)});}
  catch{return res.status(503).json({error:'Could not unregister this phone'});}
});
router.post('/android-device/test',professional,testLimit,async(req,res)=>{
  try{
    if(!await push.testDevice(req.user,req.body?.deviceId))return res.status(409).json({error:'Reconnect alerts on this phone and try again.'});
    return res.json({accepted:true});
  }catch{return res.status(503).json({error:'Test alert unavailable. Try again later.'});}
});
router.get('/mobile-operation',writeLimit,async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const key=req.get('Idempotency-Key')||'';
  if(req.get('X-ProPulse-Owner')!==req.user.role+':'+req.user.id)return res.sendStatus(403);
  if(!/^[A-Za-z0-9._:-]{8,128}$/.test(key))return res.sendStatus(400);
  try{
    const {rows}=await require('../config/database').query(
      `SELECT status FROM api_idempotency_keys WHERE user_id=$1 AND idempotency_key=$2
        AND expires_at>CURRENT_TIMESTAMP LIMIT 2`,[req.user.id,key]);
    return res.json({status:rows.length===1?rows[0].status:'unknown'});
  }catch{return res.sendStatus(503);}
});
router.get('/mobile-changes',async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(!['business','lead_partner'].includes(req.user.role))return res.sendStatus(403);
  try{return res.json(await require('../services/mobileChanges').feed(req.user,String(req.query.after??'0')));}
  catch(error){return res.sendStatus(error instanceof RangeError?400:503);}
});
router.get('/unread-count',c.unread);
router.get('/preferences',c.preferences);
router.put('/preferences',writeLimit,c.updatePreferences);
router.post('/read-all',writeLimit,c.readAll);
router.patch('/:id/read',writeLimit,(req,res,next)=>{
  const expected=req.get('X-ProPulse-Owner');
  if(expected && expected!==req.user.role+':'+req.user.id)return res.sendStatus(409);
  return next();
},c.read);
module.exports=router;
