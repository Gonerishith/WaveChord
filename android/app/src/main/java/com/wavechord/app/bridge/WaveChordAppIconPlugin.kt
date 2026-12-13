package com.wavechord.app.bridge

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Native Android Capacitor Plugin (`WaveChordAppIcon`) that switches the actual device
 * home-screen and app-drawer launcher icon using Android `<activity-alias>` components
 * declared in AndroidManifest.xml.
 *
 * Design guarantees:
 * - Preserves `.launcher.DefaultLauncherAlias` on fresh installs until the user selects a custom icon.
 * - Always enables the target `<activity-alias>` BEFORE disabling all other aliases so the app
 *   is never left without a launcher entry and never shows duplicate launcher icons.
 * - Uses `com.wavechord.app.launcher.*` manifest class names paired with `context.packageName`
 *   so both release (`com.wavechord.app`) and debug (`com.wavechord.app.debug`) builds resolve
 *   every `<activity-alias>` reliably.
 */
@CapacitorPlugin(name = "WaveChordAppIcon")
class WaveChordAppIconPlugin : Plugin() {

    private data class AliasEntry(
        val iconId: String,
        val aliasClassName: String,
        val isDefault: Boolean = false,
    )

    companion object {
        private const val PREFS_NAME = "wavechord_app_icon_prefs"
        private const val KEY_SELECTED_ICON_ID = "selected_icon_id"
        private const val MANIFEST_NAMESPACE = "com.wavechord.app"

        const val DEFAULT_ICON_ID = "default"

        private val ALIAS_ENTRIES: List<AliasEntry> = listOf(
            AliasEntry(DEFAULT_ICON_ID, "$MANIFEST_NAMESPACE.launcher.DefaultLauncherAlias", isDefault = true),
            AliasEntry("crimson-classic", "$MANIFEST_NAMESPACE.launcher.Icon01CrimsonClassicAlias"),
            AliasEntry("crimson-glow", "$MANIFEST_NAMESPACE.launcher.Icon02CrimsonGlowAlias"),
            AliasEntry("silver-classic", "$MANIFEST_NAMESPACE.launcher.Icon03SilverClassicAlias"),
            AliasEntry("frosted-glass", "$MANIFEST_NAMESPACE.launcher.Icon04FrostedGlassAlias"),
            AliasEntry("obsidian-pink", "$MANIFEST_NAMESPACE.launcher.Icon05ObsidianPinkAlias"),
            AliasEntry("obsidian-glow", "$MANIFEST_NAMESPACE.launcher.Icon06ObsidianGlowAlias"),
            AliasEntry("ruby-glass", "$MANIFEST_NAMESPACE.launcher.Icon07RubyGlassAlias"),
            AliasEntry("matte-graphite", "$MANIFEST_NAMESPACE.launcher.Icon08MatteGraphiteAlias"),
            AliasEntry("liquid-onyx", "$MANIFEST_NAMESPACE.launcher.Icon09LiquidOnyxAlias"),
            AliasEntry("glossy-rose", "$MANIFEST_NAMESPACE.launcher.Icon10GlossyRoseAlias"),
            AliasEntry("pure-white", "$MANIFEST_NAMESPACE.launcher.Icon11PureWhiteAlias"),
            AliasEntry("pearl-satin", "$MANIFEST_NAMESPACE.launcher.Icon12PearlSatinAlias"),
        )

        private val ENTRY_BY_ID: Map<String, AliasEntry> = ALIAS_ENTRIES.associateBy { it.iconId }

        /**
         * Ensures the device-persisted launcher alias remains enabled across app restarts and upgrades
         * without touching PackageManager if the active alias already matches.
         */
        fun ensurePersistedLauncherIconApplied(context: Context) {
            runCatching {
                val storedId = context
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(KEY_SELECTED_ICON_ID, null)
                    ?.trim()
                    ?.lowercase()
                    ?: return

                val target = ENTRY_BY_ID[storedId] ?: return
                if (target.isDefault) return

                val active = resolveCurrentlyEnabledEntry(context)
                if (active.iconId != target.iconId) {
                    applyLauncherAlias(context, target)
                }
            }
        }

        private fun applyLauncherAlias(context: Context, target: AliasEntry): Boolean {
            val pm = context.packageManager
            val pkg = context.packageName
            var anyChanged = false

            // Step 1: Enable the target alias BEFORE disabling others so Android never loses the launcher entry.
            val targetComponent = ComponentName(pkg, target.aliasClassName)
            if (!isAliasEffectivelyEnabled(pm, targetComponent, target.isDefault)) {
                pm.setComponentEnabledSetting(
                    targetComponent,
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP,
                )
                anyChanged = true
            }

            // Step 2: Explicitly disable every other alias to prevent duplicate launcher icons.
            for (entry in ALIAS_ENTRIES) {
                if (entry.iconId == target.iconId) continue
                val otherComponent = ComponentName(pkg, entry.aliasClassName)
                val currentState = pm.getComponentEnabledSetting(otherComponent)
                if (currentState != PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
                    pm.setComponentEnabledSetting(
                        otherComponent,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP,
                    )
                    anyChanged = true
                }
            }

            return anyChanged
        }

        private fun resolveCurrentlyEnabledEntry(context: Context): AliasEntry {
            val pm = context.packageManager
            val pkg = context.packageName

            for (entry in ALIAS_ENTRIES) {
                val component = ComponentName(pkg, entry.aliasClassName)
                if (isAliasEffectivelyEnabled(pm, component, entry.isDefault)) {
                    return entry
                }
            }

            val storedId = context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_SELECTED_ICON_ID, DEFAULT_ICON_ID)

            return ENTRY_BY_ID[storedId] ?: ENTRY_BY_ID.getValue(DEFAULT_ICON_ID)
        }

        private fun isAliasEffectivelyEnabled(
            pm: PackageManager,
            component: ComponentName,
            manifestDefaultEnabled: Boolean,
        ): Boolean {
            return when (pm.getComponentEnabledSetting(component)) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER,
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED,
                -> false
                PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> manifestDefaultEnabled
                else -> manifestDefaultEnabled
            }
        }
    }

    @PluginMethod
    fun getIconStatus(call: PluginCall) {
        try {
            val active = resolveCurrentlyEnabledEntry(context)
            val available = JSArray().apply {
                ALIAS_ENTRIES.filterNot { it.isDefault }.forEach { put(it.iconId) }
            }
            call.resolve(
                JSObject().apply {
                    put("supported", true)
                    put("platform", "android")
                    put("activeIconId", active.iconId)
                    put("activeAlias", active.aliasClassName)
                    put("isDefault", active.isDefault)
                    put("availableIconIds", available)
                },
            )
        } catch (err: Exception) {
            call.reject(err.message ?: "Unable to read Android launcher icon status.", err)
        }
    }

    @PluginMethod
    fun setAppIcon(call: PluginCall) {
        val requestedRaw = call.getString("iconId")?.trim()?.lowercase()
        if (requestedRaw.isNullOrEmpty()) {
            call.reject("Missing required iconId parameter.")
            return
        }

        val targetEntry = ENTRY_BY_ID[requestedRaw]
        if (targetEntry == null) {
            call.reject("Unsupported app icon identifier: $requestedRaw")
            return
        }

        try {
            val changed = applyLauncherAlias(context, targetEntry)
            persistSelectedIconId(targetEntry.iconId)

            call.resolve(
                JSObject().apply {
                    put("applied", true)
                    put("changed", changed)
                    put("iconId", targetEntry.iconId)
                    put("aliasName", targetEntry.aliasClassName)
                    put("isDefault", targetEntry.isDefault)
                    put("requiresLauncherRefresh", changed)
                },
            )
        } catch (err: Exception) {
            call.reject(err.message ?: "Failed to switch Android launcher icon.", err)
        }
    }

    @PluginMethod
    fun resetToDefaultIcon(call: PluginCall) {
        val defaultEntry = ENTRY_BY_ID[DEFAULT_ICON_ID]
            ?: run {
                call.reject("Default launcher alias configuration is missing.")
                return
            }

        try {
            val changed = applyLauncherAlias(context, defaultEntry)
            persistSelectedIconId(defaultEntry.iconId)

            call.resolve(
                JSObject().apply {
                    put("applied", true)
                    put("changed", changed)
                    put("iconId", defaultEntry.iconId)
                    put("aliasName", defaultEntry.aliasClassName)
                    put("isDefault", true)
                    put("requiresLauncherRefresh", changed)
                },
            )
        } catch (err: Exception) {
            call.reject(err.message ?: "Failed to restore default Android launcher icon.", err)
        }
    }

    private fun persistSelectedIconId(iconId: String) {
        context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SELECTED_ICON_ID, iconId)
            .apply()
    }
}
