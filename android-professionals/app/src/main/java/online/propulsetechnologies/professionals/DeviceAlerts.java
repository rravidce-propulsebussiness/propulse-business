package online.propulsetechnologies.professionals;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.app.job.JobParameters;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.CookieManager;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.regex.Pattern;

/** Opt-in alerts from authenticated, server-filtered marketplace. Never include customer contact data. */
public final class DeviceAlerts extends JobService {
    static final String HOST="https://propulsetechnologies.online";
    static final String CHANNEL="lead_arrivals_v1", PREFS="pp-device-alerts-v1";
    static final int JOB=4211, NOTIFICATION_ID=4212;
    private static final ExecutorService EXEC=Executors.newSingleThreadExecutor();
    private static final Pattern TEST=Pattern.compile("not\\s+for\\s+sale|test\\s+only|test\\s+lead\\s+capture",Pattern.CASE_INSENSITIVE);
    private volatile boolean stopped;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
    private static NotificationManager manager(Context c){return (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);}
    static void channels(Context c){
        NotificationChannel channel=new NotificationChannel(CHANNEL,"New matching leads",NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("New leads matching your professional services and locations");
        channel.enableVibration(true); channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager(c).createNotificationChannel(channel);
    }
    static boolean permitted(Context c){return manager(c).areNotificationsEnabled()&&
      (Build.VERSION.SDK_INT<33||c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==android.content.pm.PackageManager.PERMISSION_GRANTED);}
    static String owner(Context c){return prefs(c).getString("owner","");}
    static boolean isEnabled(Context c){return prefs(c).getBoolean("enabled",false)&&permitted(c);}
    static boolean isRequested(Context c){return prefs(c).getBoolean("enabled",false);}
    private static void push(Context c,String method){try{Class<?> cls=Class.forName("online.propulsetechnologies.professionals.FirebasePush");cls.getMethod(method,Context.class).invoke(null,c.getApplicationContext());}catch(Exception ignored){}}
    static void setOwner(Context c,String uid){
        if(!uid.matches("[1-9][0-9]{0,9}"))return;
        SharedPreferences p=prefs(c);
        if(!uid.equals(owner(c))){ manager(c).cancel(NOTIFICATION_ID);p.edit().putString("owner",uid).remove("cursor").remove("seen").remove("lastAlertAt").apply(); }
        if(isEnabled(c)){schedule(c);now(c);push(c,"sync");}
    }
    static void clear(Context c){
        push(c,"disable");
        prefs(c).edit().remove("owner").remove("cursor").remove("seen").remove("lastAlertAt").apply();
        ((JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancel(JOB);
        manager(c).cancel(NOTIFICATION_ID);
    }
    static void enable(Context c,boolean enabled){
        prefs(c).edit().putBoolean("enabled",enabled).apply();
        if(enabled){channels(c);if(isEnabled(c)&&!owner(c).isEmpty()){schedule(c);now(c);push(c,"sync");}}
        else {push(c,"disable");((JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancel(JOB);manager(c).cancel(NOTIFICATION_ID);}
    }
    private static void schedule(Context c){
        JobScheduler js=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if(js.getPendingJob(JOB)==null)js.schedule(new JobInfo.Builder(JOB,new ComponentName(c,DeviceAlerts.class))
          .setPeriodic(15*60*1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
    }
    static void now(Context c){final Context app=c.getApplicationContext();EXEC.execute(new Runnable(){public void run(){try{poll(app);}catch(Exception ignored){}}});}
    @Override public boolean onStartJob(final JobParameters p){stopped=false;EXEC.execute(new Runnable(){public void run(){try{if(!stopped)poll(DeviceAlerts.this);}catch(Exception ignored){}finally{if(!stopped)jobFinished(p,false);}}});return true;}
    @Override public boolean onStopJob(JobParameters p){stopped=true;return false;}
    private static JSONObject get(String path)throws Exception{
        if(!path.equals("/api/auth/session")&&!path.equals("/api/leads?status=available&page=1&limit=50"))throw new IOException("Invalid endpoint");
        String cookie=CookieManager.getInstance().getCookie(HOST+path);
        if(cookie==null||cookie.isEmpty())return null;
        HttpURLConnection con=(HttpURLConnection)new URL(HOST+path).openConnection();
        try{
          con.setInstanceFollowRedirects(false);con.setConnectTimeout(10000);con.setReadTimeout(15000);
          con.setRequestProperty("Accept","application/json");con.setRequestProperty("Cookie",cookie);con.setRequestProperty("Cache-Control","no-store");
          int code=con.getResponseCode();if(code==401)return null;if(code!=200)throw new IOException("Request failed");
          ByteArrayOutputStream out=new ByteArrayOutputStream();try(InputStream in=con.getInputStream()){byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>2*1024*1024)throw new IOException("Reply too large");out.write(buf,0,n);}}
          JSONObject d=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
          if(d.optBoolean("degraded")||d.optBoolean("unavailable"))throw new IOException("Temporary outage");
          return d;
        } finally {con.disconnect();}
    }
    private static long timestamp(String v){
        try{return java.time.Instant.parse(v).toEpochMilli();}catch(Exception e){try{return java.time.OffsetDateTime.parse(v).toInstant().toEpochMilli();}catch(Exception ignored){return 0;}}
    }
    private static boolean eligible(JSONObject row){
        if(!"available".equals(row.optString("status","available"))||row.optBoolean("is_purchased")||row.optBoolean("purchased")||(row.optBoolean("is_exclusive")&&!row.optBoolean("exclusive_can_buy")))return false;
        JSONObject fields=row.optJSONObject("custom_fields");
        if(TEST.matcher(row.optString("customer_name")+" "+row.optString("requirement")+" "+row.optString("title")+" "+(fields==null?"":fields.optString("Meta Form"))).find())return false;
        if(row.has("buyer_slots_remaining")&&row.optInt("buyer_slots_remaining",1)<=0)return false;
        return row.optLong("id",0)>0;
    }
    private static void poll(Context c)throws Exception {
        if(!isEnabled(c))return;String uid=owner(c);if(uid.isEmpty())return;
        JSONObject session=get("/api/auth/session");
        JSONObject u=session==null?null:session.optJSONObject("user");
        if(session==null||!session.optBoolean("authenticated")||u==null||!"business".equals(u.optString("role"))||!uid.equals(u.optString("id"))){if(uid.equals(owner(c)))clear(c);return;}
        JSONObject d=get("/api/leads?status=available&page=1&limit=50");if(d==null||!uid.equals(owner(c))||!isEnabled(c))return;
        JSONArray items=d.optJSONArray("items");if(items==null)return;push(c,"sync");
        SharedPreferences p=prefs(c);long cursor=p.getLong("cursor",0), newest=cursor;
        int count=0;long now=System.currentTimeMillis();
        // First successful poll is the baseline: no alerts for pre-existing leads.
        for(int i=0;i<items.length();i++){JSONObject row=items.optJSONObject(i);if(row==null||!eligible(row))continue;long t=timestamp(row.optString("created_at"));if(t<=0||t>now+5*60*1000L)continue;newest=Math.max(newest,t);if(cursor>0&&t>cursor&&t>now-24*60*60*1000L)count++;}
        if(!uid.equals(owner(c))||!isEnabled(c))return;
        if(cursor==0)newest=Math.max(newest,now);
        p.edit().putLong("cursor",newest).apply();
        if(count>0)show(c,count);
    }
    // A recent FCM alert already announces these arrivals; the next poll updates the local cursor.
    static void showPush(Context c,int count){
        if(!isEnabled(c)||owner(c).isEmpty())return;
        long now=System.currentTimeMillis();
        if(now-prefs(c).getLong("lastAlertAt",0)<45000L)return;
        show(c,count);
        now(c);
    }
    static void show(Context c,int count){
        if(!isEnabled(c)||owner(c).isEmpty())return;
        long now=System.currentTimeMillis();if(now-prefs(c).getLong("lastAlertAt",0)<45000L)return;
        prefs(c).edit().putLong("lastAlertAt",now).apply();
        channels(c);
        Intent intent=new Intent(c,MainActivity.class).setAction("online.propulsetechnologies.professionals.OPEN_LEADS").addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi=PendingIntent.getActivity(c,4213,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(count==1?"New lead just arrived":"New matching leads").setContentText(count==1?"A new enquiry matches your services. Tap to view.":count+" new matching enquiries. Tap to view.")
          .setColor(0xfff27442).setContentIntent(pi).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_RECOMMENDATION).build();
        manager(c).notify(NOTIFICATION_ID,n);
    }
}
