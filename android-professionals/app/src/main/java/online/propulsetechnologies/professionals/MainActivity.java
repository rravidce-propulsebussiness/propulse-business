package online.propulsetechnologies.professionals;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageInfo;
import android.content.Intent;
import android.database.Cursor;
import android.provider.OpenableColumns;
import java.math.BigDecimal;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialInterruptedException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import android.os.Handler;
import android.os.Looper;
import android.content.pm.PackageManager;
import org.json.JSONObject;
import android.webkit.*;
import android.widget.*;
import android.view.Gravity;
import android.view.View;
import java.io.*;
import java.util.*;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.JavaScriptReplyProxy;

public final class MainActivity extends Activity {
    private static final String HOST = "propulsetechnologies.online";
    private static final String BASE = "https://" + HOST;
    private JavaScriptReplyProxy reply;
    private static final int PROOF_REQUEST = 501;
    private WebView web;
    private LocalVault vault;
    private static final java.util.concurrent.ExecutorService storage=java.util.concurrent.Executors.newSingleThreadExecutor();
    private void localQuery(JSONObject q,JavaScriptReplyProxy proxy){
        if(shuttingDown)return;
        storage.execute(()->{
            JSONObject result;
            try{if("clear".equals(q.optString("op")))PrivateDocuments.clear(this);result=vault.execute(q);}
            catch(Exception failed){
                result=new JSONObject();
                try{result.put("request",q.optString("request")).put("error",true);}catch(Exception ignored){}
            }
            final String response=result.toString();
            runOnUiThread(()->{if(!shuttingDown&&onAppPage())proxy.postMessage(response);});
        });
    }
    private ValueCallback<Uri[]> fileCallback;
    private boolean shuttingDown;
    private LinearLayout splash;
    private TextView status;
    private Button retry;
    private int loadingGeneration;
    private boolean testAfterPermission;
    private void mountWebsite(){
        FrameLayout root=new FrameLayout(this);
        root.addView(web);
        splash=new LinearLayout(this);
        splash.setOrientation(LinearLayout.VERTICAL);
        splash.setGravity(Gravity.CENTER);
        splash.setBackgroundColor(0xfff7f8fa);
        splash.setClickable(true);
        TextView brand=new TextView(this);
        brand.setText("ProPulse");
        brand.setGravity(Gravity.CENTER);
        brand.setTextSize(30);
        brand.setTextColor(0xff123c55);
        brand.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        splash.addView(brand);
        status=new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setTextColor(0xff374151);
        status.setPadding(48,32,48,32);
        splash.addView(status);
        retry=new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(v->{
            web.stopLoading();
            web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
            beginLoading();
            web.loadUrl(BASE+"/login");
        });
        splash.addView(retry);
        root.addView(splash);
        setContentView(root);
        beginLoading();
    }
    private void beginLoading(){
        int gen=++loadingGeneration;
        splash.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        status.setText("Opening ProPulse…");
        pollHandler.postDelayed(()->{
            if(gen==loadingGeneration&&!shuttingDown)
                showRetry("ProPulse is taking longer than usual. You can wait or retry.");
        },5000);
    }
    private void showRetry(String message){
        splash.setVisibility(View.VISIBLE);
        status.setText(message);
        retry.setVisibility(View.VISIBLE);
    }

    private final Handler pollHandler=new Handler(Looper.getMainLooper());
    private final Runnable pollTask=new Runnable(){public void run(){if(DeviceAlerts.isEnabled(MainActivity.this)&&!DeviceAlerts.owner(MainActivity.this).isEmpty())DeviceAlerts.now(MainActivity.this);pollHandler.postDelayed(this,60000L);}};
    private String resetToken;
    private boolean openLeads;
    private boolean pageLoaded;
    private static final int ALERT_PERMISSION=502;

    private static boolean trustedHttps(Uri u) {
        return "https".equals(u.getScheme()) && u.getUserInfo()==null && (u.getPort()==-1 || u.getPort()==443);
    }
    private static boolean appOrigin(Uri u) { return trustedHttps(u) && HOST.equals(u.getHost()); }
    private static boolean appPage(Uri u) { return appOrigin(u) && u.getPath()!=null && !u.getPath().startsWith("/api/") && !u.getPath().startsWith("/uploads/"); }
    private static boolean supportedUpi(Uri u) {
        if (!"upi".equals(u.getScheme()) || !"pay".equals(u.getHost()) || u.getFragment()!=null || u.getUserInfo()!=null) return false;
        try {
            Set<String> keys=u.getQueryParameterNames();
            if (!keys.equals(new HashSet<>(Arrays.asList("pa","pn","am","cu")))) return false;
            for(String key:keys) if(u.getQueryParameters(key).size()!=1)return false;
            String pa=u.getQueryParameter("pa"), amount=u.getQueryParameter("am"), name=u.getQueryParameter("pn");
            if(pa==null||!pa.matches("[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}")||!"INR".equals(u.getQueryParameter("cu"))||name==null||name.isEmpty()||name.length()>100||amount==null||!amount.matches("[0-9]{1,8}\\.[0-9]{2}"))return false;
            BigDecimal value=new BigDecimal(amount);
            return value.signum()>0&&value.compareTo(new BigDecimal("10000000"))<=0;
        } catch(RuntimeException ex){return false;}
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        try {
            PackageInfo info=WebView.getCurrentWebViewPackage();
            if(info!=null&&info.versionName!=null){
                String major=info.versionName.split("\\.")[0];
                if(major.matches("[0-9]+")&&Integer.parseInt(major)<110){
                    new AlertDialog.Builder(this).setTitle("Update Android System WebView")
                        .setMessage("ProPulse requires a recent Android System WebView. Update Android System WebView or Chrome in the Play Store, then reopen ProPulse.")
                        .setPositiveButton("OK",new android.content.DialogInterface.OnClickListener(){@Override public void onClick(android.content.DialogInterface dialog,int which){finish();}}).setCancelable(false).show();return;
                }
            }
        }catch(Exception ignored){}
        DeviceAlerts.channels(this);
        readAction(getIntent());
        web = new WebView(this);
        web.setBackgroundColor(0xfff4f6f8);
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSaveFormData(false);
        s.setGeolocationEnabled(false);
        s.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
           !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)){
            new AlertDialog.Builder(this).setMessage("Update Android System WebView or Chrome to use ProPulse.")
                .setPositiveButton("OK",(d,w)->finish()).setCancelable(false).show();
            return;
        }
        vault=new LocalVault(getApplicationContext());
        storage.execute(()->PrivateDocuments.clear(this));
        LocalSite site=new LocalSite(getAssets());
        Set<String> origins=Collections.singleton(BASE);
        WebViewCompat.addWebMessageListener(web,"ProPulseAndroid",origins,(v,message,origin,main,proxy)->{
            if(!main || !appOrigin(origin) || !onAppPage())return;
            try {
                JSONObject data=new JSONObject(message.getData());
                if("document".equals(data.getString("action"))){
                    storage.execute(()->{try{PrivateDocuments.open(this,vault,data);}catch(Exception e){runOnUiThread(()->Toast.makeText(this,"Document could not be opened",Toast.LENGTH_LONG).show());}});return;
                }
                if("scheduleReads".equals(data.getString("action"))){ReadSync.schedule(this,data.optBoolean("enabled"));return;}
                if("updates".equals(data.getString("action"))){Updates.check(this,true);return;}
                if("logout".equals(data.getString("action"))){DeviceAlerts.clear(this);CookieManager.getInstance().removeAllCookies(done->CookieManager.getInstance().flush());return;}
                if("vault".equals(data.getString("action"))){
                    localQuery(data,proxy);
                }else if("notificationSettings".equals(data.getString("action"))){
                    launch(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
                }else if("testPhone".equals(data.getString("action"))){
                    if(DeviceAlerts.owner(this).isEmpty())return;
                    DeviceAlerts.enable(this,true);
                    if(android.os.Build.VERSION.SDK_INT>=33&&!DeviceAlerts.permitted(this)){
                        testAfterPermission=true;requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},ALERT_PERMISSION);return;
                    }
                    DeviceAlerts.testRegistration(this);
                }else if("disableAlerts".equals(data.getString("action"))){
                    DeviceAlerts.enable(this,false);
                }else if("ready".equals(data.getString("action"))){
                    final int generation=loadingGeneration;
                    // Dismiss only after this document has a frame ready to draw.
                    // A stale callback must not uncover a subsequent navigation.
                    web.postVisualStateCallback(generation,new WebView.VisualStateCallback(){
                        @Override public void onComplete(long requestId){
                            if(shuttingDown||generation!=loadingGeneration)return;
                            loadingGeneration++;
                            web.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
                            splash.setVisibility(View.GONE);
                            proxy.postMessage("{\"action\":\"readyAck\"}");
                        }
                    });
                }else if("blank".equals(data.getString("action"))){
                    showRetry("This page could not load. Check your connection and try again.");
                }else if("google".equals(data.getString("action"))){
                    reply=proxy;
                    startPicker(data.getString("state"),data.getString("clientId"));
                }else if("owner".equals(data.getString("action"))){
                    updateOwner(data.getString("id"));
                }
            }catch(Exception ignored){}
        });
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(getAssets().open("native.js"),"UTF-8"))){
            StringBuilder script=new StringBuilder();
            String line;
            while((line=reader.readLine())!=null)script.append(line).append((char)10);
            try(BufferedReader offline=new BufferedReader(new InputStreamReader(getAssets().open("offline.js"),"UTF-8"))){while((line=offline.readLine())!=null)script.append(line).append((char)10);}
            WebViewCompat.addDocumentStartJavaScript(web,script.toString(),origins);
        }catch(IOException failure){finish();return;}
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) { req.deny(); }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams parameters) {
                if (fileCallback!=null) { fileCallback.onReceiveValue(null); fileCallback=null; }
                if (view.getUrl()==null || !appPage(Uri.parse(view.getUrl()))) { callback.onReceiveValue(null); return true; }
                fileCallback=callback;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg","image/webp","application/pdf","text/csv","text/comma-separated-values"});
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,false);
                try { startActivityForResult(intent,PROOF_REQUEST); }
                catch(Exception ex){fileCallback.onReceiveValue(null);fileCallback=null;Toast.makeText(MainActivity.this,"No document picker available",Toast.LENGTH_SHORT).show();}
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){
                beginLoading();
                pageLoaded=false;
                reply=null;
                if(picker!=null)picker.cancel();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                return site.resolve(req);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req) {
                Uri u=req.getUrl();
                String scheme=u.getScheme();
                if("tel".equals(scheme)&&req.isForMainFrame()&&req.hasGesture()){
                    launch(new Intent(Intent.ACTION_DIAL,u));return true;
                }
                if("mailto".equals(scheme)&&req.isForMainFrame()&&req.hasGesture()){
                    launch(new Intent(Intent.ACTION_SENDTO,u));return true;
                }
                if("upi".equals(scheme)){
                    if(req.isForMainFrame()&&req.hasGesture()&&supportedUpi(u))launch(new Intent(Intent.ACTION_VIEW,u));
                    else Toast.makeText(MainActivity.this,"Payment link blocked. Use the receiving account shown in the app.",Toast.LENGTH_SHORT).show();
                    return true;
                }
                if(!trustedHttps(u)||!req.isForMainFrame())return true;
                if(appPage(u))return false;
                // Keep external pages outside the app bridge.
                if(req.hasGesture()&&appOrigin(u))launch(new Intent(Intent.ACTION_VIEW,u));
                return true;
            }
            @Override public void onPageFinished(WebView view,String url){if(appPage(Uri.parse(url))){pageLoaded=true;deliverAction();}}
            @Override public void onReceivedError(WebView v,WebResourceRequest req,WebResourceError error){
                if(req.isForMainFrame()){
                    loadingGeneration++;
                    showRetry("Unable to connect to ProPulse. Check your connection and retry.");
                }
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest req,WebResourceResponse res){
                if(req.isForMainFrame()){
                    loadingGeneration++;
                    showRetry("ProPulse is unavailable (HTTP "+res.getStatusCode()+"). Please retry.");
                }
            }
            @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,android.net.http.SslError error){handler.cancel();}
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
                if(!shuttingDown){Toast.makeText(MainActivity.this,"App restarted. Review any unfinished payment.",Toast.LENGTH_LONG).show();recreate();}
                return true;
            }
        });
        mountWebsite();
        if(resetToken!=null || openLeads)navigateAction();else web.loadUrl(BASE+"/login");
    }
    private boolean onAppPage(){return web!=null&&web.getUrl()!=null&&appPage(Uri.parse(web.getUrl()));}
    private void readAction(Intent intent){
        if(intent==null)return;Uri u=intent.getData();
        if(u!=null&&appOrigin(u)&&"/reset-password".equals(u.getEncodedPath())&&u.getEncodedQuery()==null){
            String frag=u.getFragment();if(frag!=null&&frag.matches("token=[A-Fa-f0-9]{64}"))resetToken=frag.substring(6);
        }
        if("online.propulsetechnologies.professionals.OPEN_LEADS".equals(intent.getAction()))openLeads=true;
    }
    private void deliverAction(){if(pageLoaded&&onAppPage())navigateAction();}
    private void navigateAction(){
        if(resetToken!=null){
            String token=resetToken;resetToken=null;
            web.loadUrl(BASE+"/reset-password#token="+token);
        }else if(openLeads){openLeads=false;web.loadUrl(BASE+"/notifications");}
    }
    private void updateOwner(String id){
        if(id.isEmpty()){if(!DeviceAlerts.owner(this).isEmpty())DeviceAlerts.clear(this);return;}
        if(!id.matches("[1-9][0-9]{0,9}"))return;
        DeviceAlerts.setOwner(this,id);
        String key="asked-test63-"+id;
        android.content.SharedPreferences prefs=getSharedPreferences("lead-alerts",MODE_PRIVATE);
        if(prefs.getBoolean(key,false))return;
        prefs.edit().putBoolean(key,true).apply();
        new AlertDialog.Builder(this).setTitle("New lead notifications")
            .setMessage("Get alerts when new leads match your services and locations?")
            .setNegativeButton("Not now",null)
            .setPositiveButton("Enable alerts",(d,w)->{
                if(!id.equals(DeviceAlerts.owner(this)))return;
                DeviceAlerts.enable(this,true);
                if(android.os.Build.VERSION.SDK_INT>=33&&!DeviceAlerts.permitted(this)){
                    testAfterPermission=false;
                    requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},ALERT_PERMISSION);
                }
            }).show();
    }

    private CancellationSignal picker;

    private void startPicker(String state,String clientId){
        if(!onAppPage() || state==null || !state.matches("[a-f0-9]{64}"))return;
        if(picker!=null)picker.cancel();
        final CancellationSignal signal=new CancellationSignal();
        picker=signal;
        if(clientId==null || !clientId.matches("1061135132590-[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com")){
            finishPicker(signal,state,"","configuration");return;
        }
        try {
            GetSignInWithGoogleOption option=new GetSignInWithGoogleOption.Builder(clientId)
                    .setNonce(state).build();
            GetCredentialRequest request=new GetCredentialRequest.Builder().addCredentialOption(option).build();
            CredentialManager.create(this).getCredentialAsync(this,request,signal,
                command -> runOnUiThread(command),
                new CredentialManagerCallback<GetCredentialResponse,GetCredentialException>(){
                    @Override public void onResult(GetCredentialResponse result){
                        try {
                            String token=GoogleIdTokenCredential.createFrom(result.getCredential().getData()).getIdToken();
                            finishPicker(signal,state,token,"");
                        } catch(Exception invalid){finishPicker(signal,state,"","invalid_response");}
                    }
                    @Override public void onError(GetCredentialException error){
                        finishPicker(signal,state,"",googleFailureCode(error));
                    }
                });
        } catch(Exception unavailable){finishPicker(signal,state,"","failed");}
    }

    private static String googleFailureCode(GetCredentialException error){
        // Only fixed, non-sensitive codes cross the bridge. Provider exception
        // messages can contain account details and must not appear in the UI.
        if(error instanceof GetCredentialCancellationException)return "cancelled";
        if(error instanceof NoCredentialException)return "missing";
        if(error instanceof GetCredentialInterruptedException)return "interrupted";
        if(error instanceof GetCredentialProviderConfigurationException)return "unavailable";
        if(error instanceof GetCredentialUnsupportedException)return "unsupported";
        return "failed";
    }

    private void finishPicker(CancellationSignal signal,String state,String token,String error){
        if(signal!=picker || signal.isCanceled() || !onAppPage())return;
        picker=null;
        if(reply!=null)reply.postMessage("{\"state\":"+JSONObject.quote(state)+",\"token\":"+
            JSONObject.quote(token)+",\"error\":"+JSONObject.quote(error)+"}");
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==ALERT_PERMISSION){if(!DeviceAlerts.owner(this).isEmpty())DeviceAlerts.enable(this,DeviceAlerts.permitted(this));
        if(testAfterPermission&&DeviceAlerts.permitted(this))DeviceAlerts.testRegistration(this);
        testAfterPermission=false;}}
    @Override protected void onResume(){super.onResume();Updates.check(this,false);pollHandler.removeCallbacks(pollTask);pollHandler.post(pollTask);if(DeviceAlerts.isEnabled(this)&&!DeviceAlerts.owner(this).isEmpty())DeviceAlerts.setOwner(this,DeviceAlerts.owner(this));}
    private static WebResourceResponse response(int status,String reason){
        return new WebResourceResponse("text/plain","UTF-8",status,reason,Collections.<String,String>emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private void launch(Intent i){try{startActivity(i);}catch(Exception ex){Toast.makeText(this,"No supported app installed",Toast.LENGTH_SHORT).show();}}
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode!=PROOF_REQUEST||fileCallback==null)return;
        Uri[] result=null;
        if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&"content".equals(data.getData().getScheme())){
            Uri uri=data.getData();
            try {
                String type=getContentResolver().getType(uri);
                long size=-1;
                try(Cursor cursor=getContentResolver().query(uri,new String[]{OpenableColumns.SIZE},null,null,null)){
                    if(cursor!=null&&cursor.moveToFirst()&&!cursor.isNull(0))size=cursor.getLong(0);
                }catch(RuntimeException ignored){}
                if(Arrays.asList("image/png","image/jpeg","image/webp","application/pdf","text/csv","text/comma-separated-values").contains(type)&&size!=0&&size<=5L*1024L*1024L&&uri.getAuthority()!=null&&!uri.getAuthority().startsWith(getPackageName()))result=new Uri[]{uri};
                else Toast.makeText(this,"Choose a PNG, JPG, WebP or PDF receipt up to 5 MB",Toast.LENGTH_SHORT).show();
            }catch(RuntimeException ex){Toast.makeText(this,"Could not open the selected receipt",Toast.LENGTH_SHORT).show();}
        }
        fileCallback.onReceiveValue(result);fileCallback=null;
    }
    @Override public void onPause(){pollHandler.removeCallbacks(pollTask);CookieManager.getInstance().flush();super.onPause();}
    @Override public void onBackPressed(){
        if(web==null){super.onBackPressed();return;}
        web.evaluateJavascript("typeof window.appBack === 'function' && window.appBack()",new ValueCallback<String>(){
            @Override public void onReceiveValue(String r){if(!"true".equals(r)){if(web!=null&&web.canGoBack())web.goBack();else finish();}}
        });
    }
    @Override public void onDestroy(){pollHandler.removeCallbacksAndMessages(null);if(picker!=null)picker.cancel();pollHandler.removeCallbacks(pollTask);shuttingDown=true;if(vault!=null)storage.execute(vault::close);if(fileCallback!=null){fileCallback.onReceiveValue(null);fileCallback=null;}if(web!=null){web.destroy();web=null;}super.onDestroy();}
}
