package com.nakorly.gymtime;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GymTimePlugin.class); // must come before super.onCreate
        super.onCreate(savedInstanceState);

        // The phone's back button: the app itself decides (it knows which
        // screen it is on, see hardwareBack in www/js/nav.js). If it has
        // nothing to go back to, the app goes to the background. It is not
        // closed, so a workout in progress is never lost.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web == null) {
                    moveTaskToBack(true);
                    return;
                }
                web.evaluateJavascript(
                    "(function () { try { return window.gymTimeBack ? window.gymTimeBack() : false; } catch (e) { return false; } })()",
                    handled -> {
                        if (!"true".equals(handled)) moveTaskToBack(true);
                    }
                );
            }
        });
    }
}
