package uk.cybertecpro.frameworkdistiller;

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppNotifyPlugin.class);
        registerPlugin(SecureKeysPlugin.class);
        registerPlugin(NativeVoicePlugin.class);
        registerPlugin(PlaybackPlugin.class);
        super.onCreate(savedInstanceState);
        // The web side drives read-aloud, so its renderer keeps the app's priority while the
        // screen is off and the page cannot be seen (1.0.6, as in ReadAloud).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && bridge != null) {
            WebView web = bridge.getWebView();
            if (web != null) web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
    }
}
