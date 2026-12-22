package online.propulsetechnologies.professionals;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.*;
import java.util.*;
import org.json.JSONObject;

// Persist only the encrypted record. Grant a single temporary file to the chosen viewer.
final class PrivateDocuments {
    private static String extension(String type){
        switch(type){
            case "application/pdf":return "pdf";
            case "image/png":return "png";
            case "image/webp":return "webp";
            case "image/jpeg":return "jpg";
            default:return "csv";
        }
    }
    private static File folder(Context c){return new File(c.getCacheDir(),"document-grants");}
    static synchronized void clear(Context c){
        File[] files=folder(c).listFiles();
        if(files!=null)for(File file:files)file.delete();
    }
    private static boolean valid(String type,byte[] data){
        if(data.length<12||data.length>1000000)return false;
        String header=new String(data,0,12,java.nio.charset.StandardCharsets.ISO_8859_1);
        switch(type){
            case "application/pdf":return header.startsWith("%PDF-");
            case "image/png":return header.startsWith("\u0089PNG\r\n\032\n");
            case "image/jpeg":return header.startsWith("\u00ff\u00d8\u00ff");
            case "image/webp":return header.startsWith("RIFF")&&header.endsWith("WEBP");
            case "text/csv":return true;
            default:return false;
        }
    }
    static void open(Activity a,LocalVault vault,JSONObject q)throws Exception{
        JSONObject read=new JSONObject().put("op","get").put("name",q.getString("name"))
            .put("owner",q.getString("owner")).put("request","document");
        if(!read.getString("name").matches("document:[a-f0-9]{64}"))return;
        JSONObject record=new JSONObject(vault.execute(read).getString("value"));
        String type=record.getString("type");
        byte[] data=android.util.Base64.decode(record.getString("data"),android.util.Base64.NO_WRAP);
        if(!valid(type,data))throw new IOException();
        File dir=folder(a);
        dir.mkdirs();
        File file=File.createTempFile("ProPulse-","."+extension(type),dir);
        try(FileOutputStream out=new FileOutputStream(file)){out.write(data);}
        new Handler(Looper.getMainLooper()).postDelayed(()->file.delete(),300000);
        a.runOnUiThread(()->{
            if(a.isFinishing()||a.isDestroyed()||!file.exists())return;
            new AlertDialog.Builder(a).setTitle("Private document")
                .setMessage("Only continue with an app you trust. It can keep a copy.")
                .setPositiveButton("Open",(d,w)->send(a,file,type,false))
                .setNeutralButton("Share",(d,w)->send(a,file,type,true))
                .setNegativeButton("Cancel",(d,w)->file.delete()).show();
        });
    }
    private static void send(Activity a,File file,String type,boolean share){
        try{
            if(!file.exists())throw new IOException();
            Uri uri=FileProvider.getUriForFile(a,a.getPackageName()+".updates",file);
            Intent i=new Intent(share?Intent.ACTION_SEND:Intent.ACTION_VIEW);
            if(share)i.setType(type).putExtra(Intent.EXTRA_STREAM,uri);
            else i.setDataAndType(uri,type);
            i.setClipData(ClipData.newRawUri("ProPulse",uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.startActivity(Intent.createChooser(i,share?"Share document":"Open document"));
        }catch(Exception ex){Toast.makeText(a,"Document expired or viewer unavailable",Toast.LENGTH_LONG).show();}
    }
}
