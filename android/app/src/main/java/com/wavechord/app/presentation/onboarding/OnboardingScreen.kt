package com.wavechord.app.presentation.onboarding

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.wavechord.app.R
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.theme.LocalWaveChordColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OnboardingScreen(
    authState: AuthUiState,
    onConnectGoogle: (Activity) -> Unit,
    onConnectSpotify: () -> Unit,
    onContinueGuest: () -> Unit,
    onScanLocalMedia: () -> Unit,
    onFinish: (languages: List<String>, genres: List<String>) -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val ext = LocalWaveChordColors.current

    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { visible = true }

    val availableLanguages = listOf("English", "Telugu", "Hindi", "Tamil", "Malayalam", "Kannada", "Punjabi", "Korean")
    val availableGenres = listOf("Pop", "Indie", "Electronic", "Soundtrack", "Classical", "Hip-Hop", "Lo-Fi", "Rock")

    val selectedLanguages = remember { mutableStateListOf("English", "Telugu", "Hindi") }
    val selectedGenres = remember { mutableStateListOf("Pop", "Indie", "Soundtrack") }
    var permissionGranted by remember { mutableStateOf(false) }

    val audioPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Manifest.permission.READ_MEDIA_AUDIO
    } else {
        Manifest.permission.READ_EXTERNAL_STORAGE
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        permissionGranted = granted
        if (granted) onScanLocalMedia()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        AnimatedVisibility(
            visible = visible,
            enter = fadeIn(tween(450)) + slideInVertically(tween(450)) { it / 12 },
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 24.dp, vertical = 28.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Image(
                        painter = painterResource(R.drawable.ic_wavechord_logo),
                        contentDescription = "WaveChord Logo",
                        modifier = Modifier.size(48.dp),
                    )
                    Spacer(modifier = Modifier.size(14.dp))
                    Column {
                        Text("WaveChord", style = MaterialTheme.typography.headlineLarge)
                        Text(
                            "Authorized streaming, local audio & synced lyrics",
                            style = MaterialTheme.typography.bodySmall,
                            color = ext.subtleText,
                        )
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                Text("Account & Music Services", style = MaterialTheme.typography.titleLarge)
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    "WaveChord works immediately as a guest—no developer API keys needed. You can optionally connect Google (for your WaveChord profile) or Spotify (for your playlists & liked tracks).",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.subtleText,
                )
                Spacer(modifier = Modifier.height(12.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { activity?.let(onConnectGoogle) },
                        enabled = authState.googleConfigured && activity != null,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Text(
                            if (authState.isGuest) {
                                if (authState.googleConfigured) "Google Sign-In" else "Google Unavailable"
                            } else {
                                authState.activeProfile.displayName
                            },
                            maxLines = 1,
                        )
                    }
                    OutlinedButton(
                        onClick = onConnectSpotify,
                        enabled = authState.spotifyConfigured,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Text(
                            when {
                                authState.spotifyAccount != null -> "Spotify Linked"
                                authState.spotifyConfigured -> "Connect Spotify"
                                else -> "Spotify Unconfigured"
                            },
                            maxLines = 1,
                        )
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))
                Text("Music Languages", style = MaterialTheme.typography.titleLarge)
                Spacer(modifier = Modifier.height(8.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    availableLanguages.forEach { lang ->
                        val selected = lang in selectedLanguages
                        FilterChip(
                            selected = selected,
                            onClick = {
                                if (selected && selectedLanguages.size > 1) selectedLanguages.remove(lang)
                                else if (!selected) selectedLanguages.add(lang)
                            },
                            label = { Text(lang) },
                        )
                    }
                }

                Spacer(modifier = Modifier.height(20.dp))
                Text("Favorite Genres", style = MaterialTheme.typography.titleLarge)
                Spacer(modifier = Modifier.height(8.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    availableGenres.forEach { genre ->
                        val selected = genre in selectedGenres
                        FilterChip(
                            selected = selected,
                            onClick = {
                                if (selected && selectedGenres.size > 1) selectedGenres.remove(genre)
                                else if (!selected) selectedGenres.add(genre)
                            },
                            label = { Text(genre) },
                        )
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))
                OutlinedButton(
                    onClick = { permissionLauncher.launch(audioPermission) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Text(
                        if (permissionGranted) "Local Music Permission Granted"
                        else "Optional: Grant Local Audio Access"
                    )
                }

                Spacer(modifier = Modifier.height(28.dp))
                Button(
                    onClick = {
                        if (authState.isGuest) onContinueGuest()
                        onFinish(selectedLanguages.toList(), selectedGenres.toList())
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = ext.accent),
                ) {
                    Text(
                        if (authState.isGuest) "Continue as Guest & Start Listening"
                        else "Start Listening",
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}
