package online.propulsetechnologies.professionals;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Data-only push wakes the same authenticated marketplace poll; no lead details on the lock screen. */
public final class FirebasePush extends FirebaseMessagingService {
    private static final ExecutorService EXEC=Executors.newSingleThreadExecutor();
    private static volatile long attemptedAt=0;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("pp-fcm-v1",Context.MODE_PRIVATE);}
    private static boolean configured(Context c){
        try{return !FirebaseApp.getApps(c).isEmpty()||FirebaseApp.initializeApp(c)!=null;}catch(Exception ignored){return false;}
    }
    public static void sync(final Context c){
        if(!configured(c)||!DeviceAlerts.isEnabled(c)||DeviceAlerts.owner(c).isEmpty())return;
        long now=System.currentTimeMillis();String owner=DeviceAlerts.owner(c);
        if(owner.equals(prefs(c).getString("registeredOwner",""))&&now-prefs(c).getLong("registeredAt",0)<6*60*60*1000L)return;
        if(now-attemptedAt<60000L)return;attemptedAt=now;
        try{
            FirebaseMessaging.getInstance().setAutoInitEnabled(true);
            FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token->register(c,token));
        }catch(Exception ignored){}
    }
    private static void register(final Context c,final String token){
        EXEC.execute(()->{
            String owner=DeviceAlerts.owner(c);
            if(owner.isEmpty()||!DeviceAlerts.isEnabled(c)||token==null||token.length()>4096)return;
            SharedPreferences p=prefs(c);String install=p.getString("install","");
            if(install.isEmpty()){install=UUID.randomUUID().toString();p.edit().putString("install",install).apply();}
            HttpURLConnection con=null;
            try{
                String endpoint=DeviceAlerts.HOST+"/api/notifications/android-device";String cookie=CookieManager.getInstance().getCookie(endpoint);
                if(cookie==null||cookie.isEmpty())return;
                con=(HttpURLConnection)new URL(endpoint).openConnection();con.setInstanceFollowRedirects(false);con.setConnectTimeout(10000);con.setReadTimeout(10000);
                con.setRequestMethod("POST");con.setRequestProperty("Origin",DeviceAlerts.HOST);con.setRequestProperty("Cookie",cookie);con.setRequestProperty("Content-Type","application/json");con.setDoOutput(true);
                byte[] body=new JSONObject().put("deviceId",install).put("token",token).put("packageName",c.getPackageName()).toString().getBytes(StandardCharsets.UTF_8);con.setFixedLengthStreamingMode(body.length);
                if(!owner.equals(DeviceAlerts.owner(c))||!DeviceAlerts.isEnabled(c))return;
                try(java.io.OutputStream out=con.getOutputStream()){out.write(body);}
                if(con.getResponseCode()==200)p.edit().putLong("registeredAt",System.currentTimeMillis()).putString("registeredOwner",owner).apply();
            }catch(Exception ignored){}finally{if(con!=null)con.disconnect();}
        });
    }
    public static void disable(Context c){
        if(!configured(c))return;
        try{FirebaseMessaging.getInstance().setAutoInitEnabled(false);FirebaseMessaging.getInstance().deleteToken();}catch(Exception ignored){}
        prefs(c).edit().remove("registeredAt").remove("registeredOwner").apply();attemptedAt=0;
    }
    @Override public void onNewToken(String token){register(this,token);}
    @Override public void onMessageReceived(RemoteMessage message){
        if(!DeviceAlerts.isEnabled(this)||!DeviceAlerts.owner(this).equals(message.getData().get("userId"))||!"new_lead".equals(message.getData().get("kind")))return;
        int count=1;
        try{count=Math.max(1,Math.min(50,Integer.parseInt(message.getData().get("count"))));}catch(Exception ignored){}
        DeviceAlerts.showPush(this,count);
    }
}
