package online.propulsetechnologies.professionals;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.*;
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
        if(!manual&&!prefs.getBoolean("permission",false)&&now-prefs.getLong("checked",0)<21600000L)return;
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
                long current=code(installed);
                if(target<=current){
                    prefs.edit().putLong("checked",now).remove("permission").apply();
                    if(manual)ui(a,()->Toast.makeText(a,"Installed "+installed.versionName+" · No newer version",Toast.LENGTH_LONG).show());
                    return;
                }
                Signature[] signers=signatures(installed);
                if(signers.length!=1)throw new SecurityException();
                java.security.cert.Certificate cert=java.security.cert.CertificateFactory.getInstance("X.509")
                    .generateCertificate(new ByteArrayInputStream(signers[0].toByteArray()));
                UpdateProof.verify(cert.getPublicKey(),a.getPackageName(),current,target,name,sha,
                    android.util.Base64.decode(meta.getString("signature"),android.util.Base64.DEFAULT));
                prefs.edit().putLong("checked",now).remove("permission").apply();
                if(!a.getPackageManager().canRequestPackageInstalls()){
                    ui(a,()->new AlertDialog.Builder(a).setTitle("ProPulse "+name+" available")
                        .setMessage("Installed "+installed.versionName+". Allow ProPulse updates in Android settings to continue.")
                        .setNegativeButton("Later",null).setPositiveButton("Settings",(d,w)->{
                            try{
                                prefs.edit().putBoolean("permission",true).apply();
                                a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+a.getPackageName())));
                            }catch(ActivityNotFoundException e){
                                Toast.makeText(a,"Installer settings unavailable",Toast.LENGTH_LONG).show();
                            }
                        }).show());
                    return;
                }
                if(a.isFinishing()||a.isDestroyed())return;
                install(a,target,name,sha);
            }catch(Exception e){
                if(manual)ui(a,()->Toast.makeText(a,"Could not verify or download an update",Toast.LENGTH_LONG).show());
            }finally{busy.set(false);}
        },"ProPulse updater").start();
    }

    // Only PackageInstaller owns the staging bytes. No copy in Downloads or app storage.
    private static void install(Activity a,long target,String name,String sha)throws Exception{
        PackageInstaller installer=a.getPackageManager().getPackageInstaller();
        SharedPreferences prefs=a.getSharedPreferences("updates",0);
        for(PackageInstaller.SessionInfo info:installer.getMySessions()){
            if(info.getSessionId()==prefs.getInt("committed",-1)&&
                    System.currentTimeMillis()-prefs.getLong("submitted",0)<3600000L)return;
            installer.abandonSession(info.getSessionId());
        }
        PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(a.getPackageName());
        if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id=installer.createSession(params);
        boolean committed=false;
        try(PackageInstaller.Session session=installer.openSession(id)){
            MessageDigest digest=MessageDigest.getInstance("SHA-256");
            ui(a,()->Toast.makeText(a,"Updating ProPulse to "+name,Toast.LENGTH_SHORT).show());
            try(InputStream in=open(target+".apk");OutputStream out=session.openWrite("base.apk",0,-1)){
                byte[] b=new byte[65536];
                int total=0,last=0;
                for(int n;(n=in.read(b))!=-1;){
                    total+=n;
                    if(total>150*1024*1024)throw new IOException();
                    out.write(b,0,n);
                    digest.update(b,0,n);
                    if(total-last>=2097152){
                        last=total;
                        int mb=total/1048576;
                        ui(a,()->Toast.makeText(a,"ProPulse update · "+mb+" MB",Toast.LENGTH_SHORT).show());
                    }
                }
                session.fsync(out);
            }
            if(!String.format(Locale.ROOT,"%064x",new java.math.BigInteger(1,digest.digest())).equals(sha))
                throw new SecurityException();
            Intent result=new Intent(a,UpdateResult.class).setAction(a.getPackageName()+".UPDATE."+id);
            PendingIntent callback=PendingIntent.getBroadcast(a,id,result,PendingIntent.FLAG_UPDATE_CURRENT|
                    (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
            prefs.edit().putInt("committed",id).putLong("submitted",System.currentTimeMillis()).commit();
            session.commit(callback.getIntentSender());
            committed=true;
        }finally{
            if(!committed){
                prefs.edit().remove("committed").remove("checked").apply();
                installer.abandonSession(id);
            }
        }
    }
}
