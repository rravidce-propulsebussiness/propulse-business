package online.propulsetechnologies.professionals;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

public final class UpdateResult extends BroadcastReceiver {
    @Override public void onReceive(Context c,Intent intent){
        SharedPreferences prefs=c.getSharedPreferences("updates",0);
        int id=prefs.getInt("committed",-1);
        if(id<0||!(c.getPackageName()+".UPDATE."+id).equals(intent.getAction()))return;
        int status=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION){
            Intent prompt=intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if(prompt!=null){
                try{c.startActivity(prompt.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));return;}
                catch(ActivityNotFoundException|SecurityException ignored){}
            }
        }
        prefs.edit().remove("committed").remove("submitted").apply();
        if(status!=PackageInstaller.STATUS_SUCCESS)
            Toast.makeText(c,"Update cancelled or unavailable. Retry in Notifications.",Toast.LENGTH_LONG).show();
    }
}
