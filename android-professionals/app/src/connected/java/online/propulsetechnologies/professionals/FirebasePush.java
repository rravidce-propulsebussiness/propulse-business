package online.propulsetechnologies.professionals;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.*;
import com.google.android.gms.tasks.Tasks;

/** The server returns only a public Android SDK identifier. Sender secrets never leave the server. */
public final class FirebasePush extends FirebaseMessagingService {
    private static final String PROJECT="propulse-business-os", SENDER="425444502827";
    private static final String APP="1:425444502827:android:46d559389bf8ae4674696e";
    private static final String API=DeviceAlerts.HOST+"/api/notifications/android-device";
    private static final ExecutorService EXEC=Executors.newSingleThreadExecutor();
    private static long attemptedAt;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("pp-fcm-v1",Context.MODE_PRIVATE);}
    private static boolean current(Context c,String owner){
        return !owner.isEmpty()&&owner.equals(DeviceAlerts.owner(c))&&DeviceAlerts.isEnabled(c);
    }
    private static synchronized boolean initialize(Context c,String apiKey){
        try{
            FirebaseApp app;
            try{app=FirebaseApp.getInstance();}
            catch(IllegalStateException absent){
                if(!apiKey.matches("AIza[A-Za-z0-9_-]{35}"))return false;
                FirebaseOptions options=new FirebaseOptions.Builder().setApplicationId(APP)
                    .setGcmSenderId(SENDER).setApiKey(apiKey).setProjectId(PROJECT).build();
                app=FirebaseApp.initializeApp(c,options);
            }
            FirebaseOptions o=app.getOptions();
            return PROJECT.equals(o.getProjectId())&&APP.equals(o.getApplicationId())&&SENDER.equals(o.getGcmSenderId());
        }catch(Exception unavailable){return false;}
    }
    static void restore(Context c){initialize(c,prefs(c).getString("sdkKey",""));}
    private static String cookie(){return CookieManager.getInstance().getCookie(API);}
    private static JSONObject call(String suffix,String cookie,JSONObject body)throws Exception{
        if(cookie==null||cookie.isEmpty())throw new IOException();
        HttpURLConnection con=(HttpURLConnection)new URL(API+suffix).openConnection();
        try{
            con.setInstanceFollowRedirects(false);con.setUseCaches(false);con.setConnectTimeout(8000);con.setReadTimeout(10000);
            con.setRequestProperty("Origin",DeviceAlerts.HOST);con.setRequestProperty("Cookie",cookie);
            con.setRequestProperty("Accept","application/json");
            if(body!=null){
                con.setRequestMethod("POST");con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");
                byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
                con.setFixedLengthStreamingMode(bytes.length);
                try(OutputStream out=con.getOutputStream()){out.write(bytes);}
            }
            if(con.getResponseCode()!=200)throw new IOException();
            ByteArrayOutputStream buf=new ByteArrayOutputStream();
            try(InputStream in=con.getInputStream()){
                byte[] b=new byte[1024];int n;
                while((n=in.read(b))!=-1){if(buf.size()+n>8192)throw new IOException();buf.write(b,0,n);}
            }
            return new JSONObject(buf.toString("UTF-8"));
        }finally{con.disconnect();}
    }
    private static void notice(Context c,String message){
        new android.os.Handler(android.os.Looper.getMainLooper()).post(()->
            android.widget.Toast.makeText(c,message,android.widget.Toast.LENGTH_LONG).show());
    }
    public static void testRegistration(Context c){
        String owner=DeviceAlerts.owner(c);
        if(!current(c,owner))return;
        notice(c,"Connecting this phone to Firebase…");
        queue(c,true);
        EXEC.execute(()->{
            if(!current(c,owner))return;
            SharedPreferences p=prefs(c);
            String install=p.getString("install","");
            if(install.isEmpty()||!owner.equals(p.getString("registeredOwner",""))){
                notice(c,"Registration failed: "+p.getString("status","unavailable"));
                return;
            }
            try{
                JSONObject result=call("/test",cookie(),new JSONObject().put("deviceId",install));
                if(!result.optBoolean("accepted"))throw new IOException();
                notice(c,"Firebase accepted the test. Check notifications.");
            }catch(Exception unavailable){notice(c,"Test request failed. Check the connection and try again.");}
        });
    }
    public static void sync(Context c){queue(c,false);}
    private static synchronized void queue(Context c,boolean force){
        String owner=DeviceAlerts.owner(c);if(!current(c,owner))return;
        SharedPreferences p=prefs(c);long now=System.currentTimeMillis();
        if(!force&&owner.equals(p.getString("registeredOwner",""))&&now-p.getLong("registeredAt",0)<21600000L)return;
        if(!force&&now-attemptedAt<60000L)return;
        attemptedAt=now;
        p.edit().putString("status","connecting").apply();
        EXEC.execute(()->{
            if(!current(c,owner))return;
            String failure="server";
            try{
                String session=cookie();
                JSONObject config=call("/config",session,null);
                if(!owner.equals(config.optString("userId"))||!config.optBoolean("senderConfigured")||!current(c,owner))throw new IOException();
                failure="config";
                String key=config.optString("apiKey","");
                if(!initialize(c,key))throw new IOException();
                if(key.matches("AIza[A-Za-z0-9_-]{35}"))p.edit().putString("sdkKey",key).apply();
                failure="token";
                FirebaseMessaging messaging=FirebaseMessaging.getInstance();
                messaging.setAutoInitEnabled(true);
                String token=Tasks.await(messaging.getToken(),30,TimeUnit.SECONDS);
                if(!current(c,owner))return;
                String install=p.getString("install","");
                if(install.isEmpty()){install=UUID.randomUUID().toString();p.edit().putString("install",install).apply();}
                failure="server";
                JSONObject result=call("",session,new JSONObject().put("deviceId",install).put("userId",owner)
                    .put("token",token).put("packageName",c.getPackageName()));
                if(!result.optBoolean("registered")||!owner.equals(result.optString("userId")))throw new IOException();
                if(current(c,owner))p.edit().putLong("registeredAt",System.currentTimeMillis())
                    .putString("registeredOwner",owner).putString("status","registered").apply();
                else remove(session,install);
            }catch(Exception e){
                if(current(c,owner))p.edit().remove("registeredAt").putString("status",failure).apply();
            }
        });
    }
    private static void remove(String session,String install){
        try{if(!install.isEmpty())call("/remove",session,new JSONObject().put("deviceId",install));}catch(Exception ignored){}
    }
    public static synchronized void disable(Context c){
        String session=cookie();
        attemptedAt=0;
        SharedPreferences p=prefs(c);String install=p.getString("install","");
        p.edit().remove("registeredAt").remove("registeredOwner").remove("status").remove("install").apply();
        EXEC.execute(()->{
            try{remove(session,install);}catch(Exception ignored){}
            try{
                FirebaseMessaging f=FirebaseMessaging.getInstance();
                f.setAutoInitEnabled(false);Tasks.await(f.deleteToken(),15,TimeUnit.SECONDS);
            }catch(Exception ignored){}
        });
    }
    @Override public void onNewToken(String token){queue(getApplicationContext(),true);}
    @Override public void onDeletedMessages(){DeviceAlerts.now(this);}
    @Override public void onMessageReceived(RemoteMessage message){
        String owner=message.getData().get("userId");
        if(!SENDER.equals(message.getFrom())||owner==null||!current(this,owner))return;
        String install=prefs(this).getString("install","");
        if(install.isEmpty()||!install.equals(message.getData().get("deviceId")))return;
        String kind=message.getData().get("kind");
        if("test".equals(kind)){DeviceAlerts.test(this,owner);return;}
        if(!"new_lead".equals(kind))return;
        String ids=message.getData().get("leadIds");
        if(ids!=null&&ids.length()<=1024)DeviceAlerts.arrivals(this,owner,java.util.Arrays.asList(ids.split(",")));
    }
}
