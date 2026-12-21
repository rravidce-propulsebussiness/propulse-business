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
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import android.os.Handler;
import android.os.Looper;
import android.content.pm.PackageManager;
import org.json.JSONObject;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.*;

/** Packaged professional UI. All authenticated data and payment verification stay on the HTTPS server. */
public final class MainActivity extends Activity {
    private static final String HOST = "propulsetechnologies.online";
    private static final String PREFIX = "/__propulse_android__/";
    private static final String BASE = "https://" + HOST + PREFIX;
    private static final int PROOF_REQUEST = 501;
    private static final Set<String> ASSETS = new HashSet<>(Arrays.asList("index.html","app.js","styles.css"));
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private boolean shuttingDown;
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
    private static boolean appPage(Uri u) { return appOrigin(u) && (PREFIX+"index.html").equals(u.getEncodedPath()); }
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
                if(major.matches("[0-9]+")&&Integer.parseInt(major)<86){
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
        // Required by the bundled UI. Only packaged scripts run. Frames, file access,
        // third-party cookies and off-origin network requests are blocked below.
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
        // Manual-only release: no third-party script, frames or cookies.
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new NativeBridge(), "ProPulseNative");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) { req.deny(); }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams parameters) {
                if (fileCallback!=null) { fileCallback.onReceiveValue(null); fileCallback=null; }
                if (view.getUrl()==null || !appPage(Uri.parse(view.getUrl()))) { callback.onReceiveValue(null); return true; }
                fileCallback=callback;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg","image/webp","application/pdf"});
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,false);
                try { startActivityForResult(intent,PROOF_REQUEST); }
                catch(Exception ex){fileCallback.onReceiveValue(null);fileCallback=null;Toast.makeText(MainActivity.this,"No document picker available",Toast.LENGTH_SHORT).show();}
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req) {
                Uri u=req.getUrl();
                if("data".equals(u.getScheme())&&!req.isForMainFrame()&&(u.toString().startsWith("data:image/png;base64,")||u.toString().startsWith("data:image/jpeg;base64,")||u.toString().startsWith("data:image/webp;base64,")))return null;
                if(!appOrigin(u)||u.getEncodedPath()==null)return response(403,"Blocked");
                if(!u.getEncodedPath().startsWith(PREFIX)){
                    // Only same-origin API traffic is allowed inside the app.
                    if(u.getEncodedPath().startsWith("/api/")&&!req.isForMainFrame())return null;
                    return response(403,"Blocked");
                }
                String f=u.getEncodedPath().substring(PREFIX.length());
                if(!ASSETS.contains(f)||!"GET".equals(req.getMethod()))return response(404,"Not Found");
                try{
                    String mime=f.endsWith(".html")?"text/html":f.endsWith(".js")?"application/javascript":"text/css";
                    Map<String,String> headers=new HashMap<>();
                    headers.put("Cache-Control","no-store");
                    headers.put("X-Content-Type-Options","nosniff");
                    headers.put("Referrer-Policy","strict-origin-when-cross-origin");
                    if(f.endsWith(".html"))headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
                    return new WebResourceResponse(mime,"UTF-8",200,"OK",headers,getAssets().open(f));
                }catch(IOException ex){return response(500,"Error");}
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
            @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,android.net.http.SslError error){handler.cancel();}
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
                if(!shuttingDown){Toast.makeText(MainActivity.this,"App restarted. Review any unfinished payment.",Toast.LENGTH_LONG).show();recreate();}
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(BASE+"index.html");
    }
    private boolean onAppPage(){return web!=null&&web.getUrl()!=null&&appPage(Uri.parse(web.getUrl()));}
    private void readAction(Intent intent){
        if(intent==null)return;Uri u=intent.getData();
        if(u!=null&&appOrigin(u)&&"/reset-password".equals(u.getEncodedPath())&&u.getEncodedQuery()==null){
            String frag=u.getFragment();if(frag!=null&&frag.matches("token=[A-Fa-f0-9]{64}"))resetToken=frag.substring(6);
        }
        if("online.propulsetechnologies.professionals.OPEN_LEADS".equals(intent.getAction()))openLeads=true;
    }
    private void deliverAction(){if(!pageLoaded||!onAppPage())return;
        if(resetToken!=null){String token=resetToken;resetToken=null;web.evaluateJavascript("window.openPasswordReset&&window.openPasswordReset("+JSONObject.quote(token)+")",null);}
        if(openLeads){openLeads=false;web.evaluateJavascript("window.openLeadAlerts&&window.openLeadAlerts()",null);}
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);readAction(intent);deliverAction();}
    private final class NativeBridge {
        @JavascriptInterface public void setSession(final String id){runOnUiThread(new Runnable(){public void run(){if(onAppPage())DeviceAlerts.setOwner(MainActivity.this,id);}});}
        @JavascriptInterface public void clearSession(){runOnUiThread(new Runnable(){public void run(){if(onAppPage())DeviceAlerts.clear(MainActivity.this);}});}
        @JavascriptInterface public String deliveryStatus(){
            return getSharedPreferences("pp-fcm-v1",MODE_PRIVATE).getString("status","periodic");
        }
        @JavascriptInterface public String alertDeviceId(){
            return DeviceAlerts.isEnabled(MainActivity.this)?getSharedPreferences("pp-fcm-v1",MODE_PRIVATE).getString("install",""):"";
        }
        @JavascriptInterface public String alertStatus(){return DeviceAlerts.isEnabled(MainActivity.this)?"enabled":DeviceAlerts.isRequested(MainActivity.this)?"permission_required":"disabled";}
        @JavascriptInterface public void setAlerts(final boolean enabled){runOnUiThread(new Runnable(){public void run(){if(!onAppPage())return;DeviceAlerts.enable(MainActivity.this,enabled);if(enabled&&!DeviceAlerts.permitted(MainActivity.this)){
            if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},ALERT_PERMISSION);
            else launch(new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName())
                    .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,DeviceAlerts.CHANNEL));
        }reportAlertStatus();}});}
        @JavascriptInterface public void pickGoogleAccount(String state,String clientId){
            runOnUiThread(() -> startPicker(state,clientId));
        }
    }

    private CancellationSignal picker;

    private void startPicker(String state,String clientId){
        if(!onAppPage() || state==null || !state.matches("[a-f0-9]{64}") || clientId==null ||
                !clientId.matches("[A-Za-z0-9._-]+[.]apps[.]googleusercontent[.]com"))return;
        if(picker!=null)picker.cancel();
        final CancellationSignal signal=new CancellationSignal();
        picker=signal;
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
                        } catch(Exception invalid){finishPicker(signal,state,"","failed");}
                    }
                    @Override public void onError(GetCredentialException error){
                        finishPicker(signal,state,"",error instanceof GetCredentialCancellationException ?
                            "cancelled" : error instanceof NoCredentialException ? "missing" : "failed");
                    }
                });
        } catch(Exception unavailable){finishPicker(signal,state,"","failed");}
    }

    private void finishPicker(CancellationSignal signal,String state,String token,String error){
        if(signal!=picker || signal.isCanceled() || !onAppPage())return;
        picker=null;
        web.evaluateJavascript("window.onNativeGoogle("+JSONObject.quote(state)+","+
                JSONObject.quote(token)+","+JSONObject.quote(error)+")",null);
    }
    private void reportAlertStatus(){if(onAppPage())web.evaluateJavascript("window.onAlertStatus&&window.onAlertStatus("+JSONObject.quote(DeviceAlerts.isEnabled(this)?"enabled":DeviceAlerts.isRequested(this)?"permission_required":"disabled")+")",null);}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==ALERT_PERMISSION){if(DeviceAlerts.permitted(this))DeviceAlerts.enable(this,true);reportAlertStatus();}}
    @Override protected void onResume(){super.onResume();pollHandler.removeCallbacks(pollTask);pollHandler.post(pollTask);if(DeviceAlerts.isEnabled(this)&&!DeviceAlerts.owner(this).isEmpty())DeviceAlerts.setOwner(this,DeviceAlerts.owner(this));reportAlertStatus();}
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
                if(Arrays.asList("image/png","image/jpeg","image/webp","application/pdf").contains(type)&&size!=0&&size<=5L*1024L*1024L&&uri.getAuthority()!=null&&!uri.getAuthority().startsWith(getPackageName()))result=new Uri[]{uri};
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
    @Override public void onDestroy(){if(picker!=null)picker.cancel();pollHandler.removeCallbacks(pollTask);shuttingDown=true;if(fileCallback!=null){fileCallback.onReceiveValue(null);fileCallback=null;}if(web!=null){web.destroy();web=null;}super.onDestroy();}
}
