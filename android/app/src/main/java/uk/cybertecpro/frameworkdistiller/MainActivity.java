package uk.cybertecpro.frameworkdistiller;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppNotifyPlugin.class);
        registerPlugin(SecureKeysPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
