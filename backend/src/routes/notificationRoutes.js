const router=require('express').Router();
require('../utils/numericRouteParams').numericRouteParams(router,'id');
const auth=require('../middleware/authMiddleware');
const c=require('../controllers/notificationController');
const rateLimit=require('../middleware/rateLimitMiddleware');
const writeLimit=rateLimit({windowMs:60*1000,max:60});
router.use(auth);
router.get('/',c.list);
router.post('/android-device',writeLimit,async(req,res)=>{
  if(req.user?.role!=='business')return res.status(403).json({error:'Professionals only'});
  try{const push=require('../services/androidPushService');if(!await push.register(req.user,req.body||{}))return res.status(400).json({error:'Invalid Android registration'});return res.json({registered:true});}
  catch(error){return res.status(503).json({error:'Device registration temporarily unavailable'});}
});
router.get('/unread-count',c.unread);
router.get('/preferences',c.preferences);
router.put('/preferences',writeLimit,c.updatePreferences);
router.post('/read-all',writeLimit,c.readAll);
router.patch('/:id/read',writeLimit,c.read);
module.exports=router;
