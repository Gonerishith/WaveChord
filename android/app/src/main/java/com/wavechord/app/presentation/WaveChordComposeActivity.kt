package com.wavechord.app.presentation

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import com.wavechord.app.presentation.navigation.WaveChordRoot
import dagger.hilt.android.AndroidEntryPoint

/**
 * Optional standalone Jetpack Compose host activity preserved alongside the Capacitor UI host.
 */
@AndroidEntryPoint
class WaveChordComposeActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        handleOAuthIntent(intent)
        setContent {
            WaveChordRoot(viewModel = viewModel)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleOAuthIntent(intent)
    }

    private fun handleOAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "wavechord" && data.host == "oauth") {
            when {
                data.path?.startsWith("/spotify") == true -> viewModel.handleSpotifyRedirect(data)
                data.path?.startsWith("/youtube") == true -> viewModel.handleYouTubeRedirect(data)
            }
        }
    }
}
