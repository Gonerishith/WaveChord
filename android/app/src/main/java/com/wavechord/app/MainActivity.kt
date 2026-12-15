package com.wavechord.app

import android.content.Intent
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import com.getcapacitor.BridgeActivity
import com.wavechord.app.bridge.WaveChordAppIconPlugin
import com.wavechord.app.bridge.WaveChordMedia3Plugin
import com.wavechord.app.bridge.WaveChordReplayPlugin
import dagger.hilt.android.AndroidEntryPoint

/**
 * Primary Capacitor BridgeActivity packaging WaveChord's React + TypeScript Liquid Glass UI
 * alongside the native AndroidX Media3 / ExoPlayer foreground audio service and custom DSP pipeline.
 */
@AndroidEntryPoint
class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        WaveChordAppIconPlugin.ensurePersistedLauncherIconApplied(applicationContext)
        registerPlugin(WaveChordMedia3Plugin::class.java)
        registerPlugin(WaveChordReplayPlugin::class.java)
        registerPlugin(WaveChordAppIconPlugin::class.java)
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        handleOAuthIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleOAuthIntent(intent)
    }

    private fun handleOAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "wavechord" && data.host == "oauth") {
            bridge?.triggerWindowJSEvent(
                "wavechordOAuthCallback",
                "{ \"url\": \"${data.toString().replace("\"", "\\\"")}\" }",
            )
        }
    }
}
