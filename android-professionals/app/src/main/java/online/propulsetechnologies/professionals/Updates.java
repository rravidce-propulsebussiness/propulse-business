package online.propulsetechnologies.professionals;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.*;
import androidx.core.content.FileProvider;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Direct distribution only. The feed cannot choose an arbitrary URL or signer. */
final class Updates {
    private static final String ROOT="https://propulsetechnologies.online/android-releases/";
    private static final AtomicBoolean busy=new AtomicBoolean();
    private static InputStream open(String name)throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URL(ROOT+name).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(8000);
        c.setReadTimeout(20000);
        if(c.getResponseCode()!=200){c.disconnect();throw new IOException();}
        return c.getInputStream();
    }
    private static long code(PackageInfo p){
        return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;
    }
    private static Signature[] signatures(PackageInfo p){
        return Build.VERSION.SDK_INT>=28?p.signingInfo.getApkContentsSigners():p.signatures;
    }
    private static void ui(Activity a,Runnable r){
        a.runOnUiThread(()->{if(!a.isDestroyed()&&!a.isFinishing())r.run();});
    }
    static void check(Activity a,boolean manual){
        SharedPreferences prefs=a.getSharedPreferences("updates",0);
        long now=System.currentTimeMillis();
        if(!manual&&now-prefs.getLong("checked",0)<86400000L)return;
        if(!busy.compareAndSet(false,true))return;
        new Thread(()->{
            try{
                int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
                PackageInfo installed=a.getPackageManager().getPackageInfo(a.getPackageName(),flags);
                ByteArrayOutputStream buf=new ByteArrayOutputStream();
                try(InputStream in=open("latest.json")){
                    byte[] b=new byte[1024];
                    for(int n;(n=in.read(b))!=-1;){
                        if(buf.size()+n>4096)throw new IOException();
                        buf.write(b,0,n);
                    }
                }
                JSONObject meta=new JSONObject(buf.toString("UTF-8"));
                long target=meta.getLong("versionCode");
                String name=meta.getString("versionName"),sha=meta.getString("sha256");
                if(target<1||!name.matches("[0-9.]{1,20}")||!sha.matches("[0-9a-f]{64}"))throw new IOException();
                prefs.edit().putLong("checked",now).apply();
                boolean newer=target>code(installed);
                if(manual||newer)ui(a,()->{
                    AlertDialog.Builder dialog=new AlertDialog.Builder(a).setTitle("ProPulse updates")
                        .setMessage("Installed "+installed.versionName+" · Latest "+name)
                        .setNegativeButton("Close",null);
                    if(newer)dialog.setPositiveButton("Download",(d,w)->download(a,installed,flags,target,name,sha));
                    dialog.show();
                });
            }catch(Exception e){
                if(manual)ui(a,()->Toast.makeText(a,"Update information unavailable",Toast.LENGTH_LONG).show());
            }finally{busy.set(false);}
        }).start();
    }
    private static void download(Activity a,PackageInfo installed,int flags,long target,String name,String sha){
        if(!a.getPackageManager().canRequestPackageInstalls()){
            try{a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+a.getPackageName())));}
            catch(ActivityNotFoundException e){Toast.makeText(a,"Installer permission unavailable",Toast.LENGTH_LONG).show();}
            return;
        }
        if(!busy.compareAndSet(false,true))return;
        TextView progress=new TextView(a);
        progress.setPadding(48,32,48,32);
        AlertDialog dialog=new AlertDialog.Builder(a).setTitle("Downloading ProPulse "+name)
            .setView(progress).setCancelable(false).show();
        new Thread(()->{
            File dir=new File(a.getCacheDir(),"updates");
            File file=new File(dir,target+".apk");
            try{
                dir.mkdirs();
                MessageDigest digest=MessageDigest.getInstance("SHA-256");
                try(InputStream in=open(target+".apk");OutputStream out=new FileOutputStream(file)){
                    byte[] b=new byte[32768];
                    int total=0,last=-1;
                    for(int n;(n=in.read(b))!=-1;){
                        total+=n;
                        if(total>150*1024*1024)throw new IOException();
                        digest.update(b,0,n);
                        out.write(b,0,n);
                        int kb=total/1024;
                        if(kb-last>=256){last=kb;ui(a,()->progress.setText(kb+" KB downloaded"));}
                    }
                }
                if(!String.format(Locale.ROOT,"%064x",new java.math.BigInteger(1,digest.digest())).equals(sha))throw new SecurityException();
                PackageInfo next=a.getPackageManager().getPackageArchiveInfo(file.getPath(),flags);
                if(next==null||!installed.packageName.equals(next.packageName)||code(next)!=target||
                   target<=code(installed)||!name.equals(next.versionName)||signatures(installed).length!=1||
                   !Arrays.equals(signatures(installed),signatures(next)))throw new SecurityException();
                ui(a,()->{
                    try{
                        Uri uri=FileProvider.getUriForFile(a,a.getPackageName()+".updates",file);
                        a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                    }catch(Exception e){Toast.makeText(a,"Android installer unavailable",Toast.LENGTH_LONG).show();}
                });
            }catch(Exception e){
                file.delete();
                ui(a,()->Toast.makeText(a,"Update download or verification failed",Toast.LENGTH_LONG).show());
            }finally{busy.set(false);ui(a,dialog::dismiss);}
        }).start();
    }
}
