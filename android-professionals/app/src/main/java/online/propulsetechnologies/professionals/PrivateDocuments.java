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
import org.json.JSONTokener;

// Persist only the encrypted record. Grant a single temporary file to the chosen viewer.
final class PrivateDocuments {
    private static String extension(String type){
        switch(type){
            case "application/pdf":return "pdf";
            case "image/png":return "png";
            case "image/webp":return "webp";
            case "image/jpeg":return "jpg";
            case "video/mp4":return "mp4";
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
            case "video/mp4":return header.startsWith("ftyp",4);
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
        String base=read.getString("name");
        int count=record.getInt("count");
        String revision=record.getString("revision");
        if(count<1||count>32||!revision.matches("[a-f0-9-]{36}"))throw new IOException();
        File dir=folder(a);
        dir.mkdirs();
        File file=File.createTempFile("ProPulse-","."+extension(type),dir);
        try(FileOutputStream out=new FileOutputStream(file)){
            int total=0;
            for(int i=0;i<count;i++){
                read.put("name",base+":"+revision+":"+i);
                String value=vault.execute(read).getString("value");
                byte[] part=android.util.Base64.decode((String)new JSONTokener(value).nextValue(),android.util.Base64.NO_WRAP);
                if(part.length>393216||(i==0&&!valid(type,part)))throw new IOException();
                out.write(part);
                total+=part.length;
            }
            if(total!=record.getInt("size"))throw new IOException();
        }catch(Exception ex){file.delete();throw ex;}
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
