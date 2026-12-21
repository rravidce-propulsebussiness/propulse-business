'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../src/services/notificationScheduler.js'),'utf8');
let owner=true, configured=false, sends=0, released=0, fail=false;
const services={
 './notificationService':{processEmailDeliveries:async()=>({sent:2})},
 './intervalSchedulerService':{runScheduled:()=>{}},
 './androidPushService':{senderConfigured:()=>configured,processAndroidPush:async()=>{
   if(fail)throw new Error('simulated error');
   sends++;return {sent:1};
 }},
 './backgroundJobControlService':{
   acquireLease:async key=>{assert.equal(key,'professionals_android_push');return owner?'lease':null;},
   releaseLease:async(key,id)=>{assert.equal(id,'lease');released++;}
 }
};
const context={module:{exports:{}},require:key=>services[key],process:{env:{}},console};
vm.runInNewContext(code,context);
const scheduler=context.module.exports;
(async()=>{
 assert.equal((await scheduler.runAndroidDelivery()).configured,false);
 configured=true;owner=false;assert.equal((await scheduler.runAndroidDelivery()).busy,true);
 assert.equal(sends,0);
 owner=true;
 const [a,b]=await Promise.all([scheduler.runAndroidDelivery(),scheduler.runAndroidDelivery()]);
 assert.equal(a.sent,1);assert.equal(b.busy,true);assert.equal(sends,1);assert.equal(released,1);
 fail=true;await assert.rejects(scheduler.runAndroidDelivery(),/simulated error/);assert.equal(released,2);
 assert.equal((await scheduler.runNotificationDeliveryCore()).sent,2);
 fail=false;assert.equal((await scheduler.runAndroidDelivery()).sent,1);
 console.log('PASS disabled sender, single worker, lease recovery, independent email and Android delivery');
})().catch(error=>{console.error(error);process.exitCode=1;});
