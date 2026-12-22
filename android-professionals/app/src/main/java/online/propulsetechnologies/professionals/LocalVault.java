package online.propulsetechnologies.professionals;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.security.keystore.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

// The schema, opaque lookup hashes, sizes and expirations are visible to SQLite.
// All values are encrypted individually. Account and record are authenticated as AAD.
final class LocalVault extends SQLiteOpenHelper {
    private static final String ALIAS="propulse.offline.1";
    private static final long LEASE=15*60*1000L;
    LocalVault(Context c){super(c,"pp-local.db",null,2);setWriteAheadLoggingEnabled(true);}
    public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE records(k TEXT PRIMARY KEY,payload BLOB NOT NULL,expiry INTEGER NOT NULL)");
        onUpgrade(db,1,2);
    }
    public void onUpgrade(SQLiteDatabase db,int old,int version){
        if(old<2){
            db.execSQL("ALTER TABLE records ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0");
            db.execSQL("CREATE INDEX expiry_idx ON records(pinned,expiry)");
        }
    }
    private SecretKey key()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return gen.generateKey();
    }
    private String hash(String id)throws Exception{
        return android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8)),2);
    }
    private String read(SQLiteDatabase db,String id,long now)throws Exception{
        try(Cursor c=db.rawQuery("SELECT substr(payload,1,524288),expiry,length(payload) FROM records WHERE k=?",new String[]{hash(id)})){
            if(!c.moveToFirst()||c.getLong(1)<=now)return null;
            int size=c.getInt(2);
            if(size<28||size>8388636)throw new SQLiteException("Invalid record size");
            byte[] data=c.getBlob(0);
            if(size>data.length){
                // Keep each SQLite CursorWindow bounded even for a multi-megabyte inventory.
                int pos=data.length;
                data=Arrays.copyOf(data,size);
                while(pos<size){
                    try(Cursor part=db.rawQuery("SELECT substr(payload,?,524288) FROM records WHERE k=?",
                        new String[]{String.valueOf(pos+1),hash(id)})){
                        if(!part.moveToFirst())throw new SQLiteException();
                        byte[] chunk=part.getBlob(0);
                        if(chunk.length==0)throw new SQLiteException();
                        System.arraycopy(chunk,0,data,pos,chunk.length);
                        pos+=chunk.length;
                    }
                }
            }
            Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
            aes.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,data,0,12));
            aes.updateAAD((id+":"+c.getLong(1)).getBytes(StandardCharsets.UTF_8));
            return new String(aes.doFinal(data,12,data.length-12),StandardCharsets.UTF_8);
        }
    }
    private void write(SQLiteDatabase db,String id,String value,long expiry,boolean pinned)throws Exception{
        if(value.getBytes(StandardCharsets.UTF_8).length>8388608)throw new IllegalArgumentException();
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.ENCRYPT_MODE,key());
        aes.updateAAD((id+":"+expiry).getBytes(StandardCharsets.UTF_8));
        byte[] data=aes.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] payload=java.nio.ByteBuffer.allocate(12+data.length).put(aes.getIV()).put(data).array();
        db.execSQL("INSERT OR REPLACE INTO records VALUES(?,?,?,?)",new Object[]{hash(id),payload,expiry,pinned?1:0});
        long limit=(pinned?32L:28L)*1024*1024;
        long used=android.database.DatabaseUtils.longForQuery(db,"SELECT coalesce(sum(length(payload)),0) FROM records",null);
        if(used>limit){
            db.delete("records","expiry<=?",new String[]{Long.toString(System.currentTimeMillis())});
            used=android.database.DatabaseUtils.longForQuery(db,"SELECT coalesce(sum(length(payload)),0) FROM records",null);
            // Evict only reproducible views. Never remove the active session or pending work.
            try(Cursor old=db.rawQuery("SELECT k,length(payload) FROM records WHERE pinned=0 AND k NOT IN (?,?) ORDER BY expiry",
                    new String[]{hash("session"),hash(id)})){
                ArrayList<String> keys=new ArrayList<>();
                while(used>limit&&old.moveToNext()){keys.add(old.getString(0));used-=old.getLong(1);}
                if(used>limit)throw new SQLiteFullException();
                for(String k:keys)db.delete("records","k=?",new String[]{k});
            }
        }
    }
    void acknowledge(String owner,String id)throws Exception{
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            long now=System.currentTimeMillis();
            String session=read(db,"session",now);
            if(session==null||!owner.equals(new JSONObject(session).getString("owner")))return;
            String key=owner+":queue:reads";
            String value=read(db,key,now);
            if(value==null)return;
            JSONArray ids=new JSONArray(value);
            for(int i=ids.length()-1;i>=0;i--)if(id.equals(ids.getString(i)))ids.remove(i);
            write(db,key,ids.toString(),Long.MAX_VALUE,true);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    JSONObject execute(JSONObject q)throws Exception{
        JSONObject result=new JSONObject().put("request",q.getString("request"));
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            long now=System.currentTimeMillis();
            String op=q.getString("op");
            String session=read(db,"session",now);
            JSONObject active=session==null?null:new JSONObject(session);
            if(active!=null&&active.getLong("issued")>now)active=null;
            if("clear".equals(op)){
                // Quarantine unsent drafts. Only a fresh sign-in as the same owner unlocks them.
                db.delete("records","pinned=0",null);
            }else if("login".equals(op)){
                String owner=q.getString("owner");
                if(!owner.matches("(business|lead_partner):[1-9][0-9]{0,15}"))throw new SecurityException();
                if(active==null||!owner.equals(active.optString("owner")))db.delete("records","pinned=0",null);
                JSONObject record=new JSONObject().put("owner",owner).put("issued",now).put("user",q.getJSONObject("user"));
                write(db,"session",record.toString(),now+LEASE,false);
                db.delete("records","pinned=0 AND expiry<=?",new String[]{Long.toString(now)});
            }else if(op.startsWith("public-")){
                String name=q.getString("name");
                if(!name.matches("cities|customer-flows/(build|design|property)|choices-(build|design|property)"))
                    throw new SecurityException();
                String id="catalog:"+name;
                if("public-get".equals(op))result.put("value",read(db,id,now));
                else if("public-delete".equals(op))db.delete("records","k=?",new String[]{hash(id)});
                else if("public-put".equals(op))write(db,id,q.getString("value"),now+86400000L,true);
                else throw new SecurityException();
            }else if("session".equals(op)){
                if(active!=null)result.put("value",active.toString());
            }else{
                if(active==null||!active.getString("owner").equals(q.getString("owner")))throw new SecurityException();
                String name=q.getString("name");
                if(name.length()>2048)throw new SecurityException();
                String id=active.getString("owner")+":"+name;
                boolean pinned=name.startsWith("draft:")||name.startsWith("queue:");
                if("get".equals(op))result.put("value",read(db,id,now));
                else if("delete".equals(op))db.delete("records","k=?",new String[]{hash(id)});
                else if("put".equals(op))write(db,id,q.getString("value"),pinned?Long.MAX_VALUE:now+LEASE,pinned);
                else throw new SecurityException();
            }
            db.setTransactionSuccessful();
            return result;
        }finally{db.endTransaction();}
    }
}
