package com.wavechord.app

import com.wavechord.shared.core.CapabilityState
import com.wavechord.shared.network.HttpClientFactory
import com.wavechord.shared.providers.YouTubeAuthorizedProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProviderCapabilityTest {

    @Test
    fun youtubeEnforcesVisibleVideoAndDisablesDownloadsAndPrivateSync() {
        val provider = YouTubeAuthorizedProvider(HttpClientFactory.create(), apiKey = "")
        assertTrue(provider.capabilities.requiresVisibleVideoPlayer)
        assertFalse(provider.capabilities.backgroundAudioAllowed)
        assertEquals(CapabilityState.RESTRICTED_BY_POLICY, provider.capabilities.offlineDownload.state)
        assertEquals(CapabilityState.RESTRICTED_BY_POLICY, provider.capabilities.likedSongs.state)
        assertEquals(CapabilityState.REQUIRES_AUTHORIZATION, provider.capabilities.search.state)
    }
}
