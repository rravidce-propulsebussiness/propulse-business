package online.propulsetechnologies.professionals;

import android.app.Application;

/** Restore the verified public Firebase options even when FCM starts a cold process. */
public final class PushApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        FirebasePush.restore(this);
    }
}
