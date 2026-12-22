package online.propulsetechnologies.professionals;

import android.app.job.*;
import android.content.*;
import android.webkit.CookieManager;
import java.net.*;
import org.json.*;

// Independent from essential lead alerts. Never replay money, form or purchase requests.
public final class ReadSync extends JobService {
    private static final int JOB=4215;
    private volatile boolean stopped;
    static void schedule(Context c,boolean enabled){
        JobScheduler jobs=c.getSystemService(JobScheduler.class);
        if(!enabled){jobs.cancel(JOB);return;}
        jobs.schedule(new JobInfo.Builder(JOB,new ComponentName(c,ReadSync.class))
            .setPersisted(true).setMinimumLatency(30000)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }
    private JSONObject request(String op,String owner,String name)throws Exception{
        return new JSONObject().put("op",op).put("request","job").put("owner",owner).put("name",name);
    }
    private boolean flush()throws Exception{
        try(LocalVault db=new LocalVault(this)){
            String record=db.execute(request("session","","")).optString("value","");
            if(record.isEmpty())return false;
            String owner=new JSONObject(record).getString("owner");
            JSONObject setting=request("get",owner,"draft:sync-enabled");
            JSONObject reads=request("get",owner,"queue:reads");
            JSONArray ids=new JSONArray(db.execute(reads).optString("value","[]"));
            for(int i=0;i<ids.length();i++){
                if(stopped||"false".equals(db.execute(setting).optString("value")))return false;
                String id=ids.getString(i);
                if(!id.matches("[1-9][0-9]{0,18}"))return false;
                String url=DeviceAlerts.HOST+"/api/notifications/"+id+"/read";
                String cookie=CookieManager.getInstance().getCookie(url);
                if(cookie==null||cookie.isEmpty())return false;
                HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
                try{
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(7000);
                    c.setReadTimeout(8000);
                    c.setRequestMethod("PATCH");
                    c.setRequestProperty("Cookie",cookie);
                    c.setRequestProperty("Origin",DeviceAlerts.HOST);
                    c.setRequestProperty("X-ProPulse-Owner",owner);
                    int status=c.getResponseCode();
                    if(status==401||status==403||status==409)return false;
                    if(status!=200&&status!=404)return true;
                    db.acknowledge(owner,id);
                }finally{c.disconnect();}
                if(i==19)return ids.length()>20;
            }
        }
        return false;
    }
    @Override public boolean onStartJob(JobParameters p){
        stopped=false;
        new Thread(()->{
            boolean retry;
            try{retry=flush();}catch(Exception ex){retry=true;}
            if(!stopped)jobFinished(p,retry);
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p){stopped=true;return true;}
}
