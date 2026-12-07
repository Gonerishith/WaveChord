package com.wavechord.app.database

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.wavechord.shared.core.UserPreferences
import com.wavechord.shared.network.HttpClientFactory
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import javax.inject.Inject
import javax.inject.Singleton

private val Context.waveChordDataStore: DataStore<Preferences> by preferencesDataStore(name = "wavechord_prefs")

@Singleton
class PreferencesStore @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    private val json = HttpClientFactory.sharedJson
    private val prefsKey = stringPreferencesKey("user_preferences_json")

    val preferencesFlow: Flow<UserPreferences> = context.waveChordDataStore.data.map { prefs ->
        val raw = prefs[prefsKey]
        if (raw.isNullOrBlank()) {
            UserPreferences()
        } else {
            runCatching { json.decodeFromString<UserPreferences>(raw) }.getOrDefault(UserPreferences())
        }
    }

    suspend fun update(transform: (UserPreferences) -> UserPreferences) {
        context.waveChordDataStore.edit { prefs ->
            val current = prefs[prefsKey]?.let {
                runCatching { json.decodeFromString<UserPreferences>(it) }.getOrNull()
            } ?: UserPreferences()
            prefs[prefsKey] = json.encodeToString(transform(current))
        }
    }
}
