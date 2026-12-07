package com.wavechord.app.presentation.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.wavechord.shared.core.AccentPreset
import com.wavechord.shared.core.ThemeMode

@Immutable
data class WaveChordExtendedColors(
    val canvasBackground: Color,
    val surfaceElevated: Color,
    val glassSurface: Color,
    val glassBorder: Color,
    val subtleText: Color,
    val accent: Color,
)

val LocalWaveChordColors = staticCompositionLocalOf {
    WaveChordExtendedColors(
        canvasBackground = Color.Black,
        surfaceElevated = Color(0xFF0E0E12),
        glassSurface = Color(0xCC16161B),
        glassBorder = Color(0x26FFFFFF),
        subtleText = Color(0xFFA1A1AA),
        accent = Color(0xFFF43F5E),
    )
}

private val WaveChordTypography = Typography(
    headlineLarge = TextStyle(fontWeight = FontWeight.Bold, fontSize = 28.sp, letterSpacing = (-0.4).sp),
    headlineSmall = TextStyle(fontWeight = FontWeight.Bold, fontSize = 22.sp, letterSpacing = (-0.3).sp),
    titleLarge = TextStyle(fontWeight = FontWeight.Bold, fontSize = 18.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
    bodyMedium = TextStyle(fontWeight = FontWeight.Normal, fontSize = 14.sp),
    bodySmall = TextStyle(fontWeight = FontWeight.Normal, fontSize = 12.sp),
    labelSmall = TextStyle(fontWeight = FontWeight.Medium, fontSize = 11.sp),
)

@Composable
fun WaveChordTheme(
    themeMode: ThemeMode = ThemeMode.AMOLED,
    accentPreset: AccentPreset = AccentPreset.DYNAMIC_ARTWORK,
    dynamicArtworkColor: Color? = null,
    content: @Composable () -> Unit,
) {
    val systemDark = isSystemInDarkTheme()
    val useDark = when (themeMode) {
        ThemeMode.LIGHT -> false
        ThemeMode.DARK, ThemeMode.AMOLED -> true
        ThemeMode.SYSTEM -> systemDark
    }
    val isAmoled = themeMode == ThemeMode.AMOLED || (themeMode == ThemeMode.SYSTEM && systemDark)

    val resolvedAccent = when {
        accentPreset == AccentPreset.DYNAMIC_ARTWORK && dynamicArtworkColor != null -> dynamicArtworkColor
        accentPreset == AccentPreset.AMBER -> Color(0xFFF59E0B)
        accentPreset == AccentPreset.COBALT -> Color(0xFF3B82F6)
        accentPreset == AccentPreset.EMERALD -> Color(0xFF10B981)
        accentPreset == AccentPreset.VIOLET -> Color(0xFF8B5CF6)
        else -> Color(0xFFF43F5E)
    }

    val colorScheme = if (useDark) {
        val bg = if (isAmoled) Color.Black else Color(0xFF0A0A0D)
        val surface = if (isAmoled) Color(0xFF0C0C10) else Color(0xFF141419)
        darkColorScheme(
            primary = resolvedAccent,
            onPrimary = Color.White,
            background = bg,
            onBackground = Color.White,
            surface = surface,
            onSurface = Color(0xFFF4F4F5),
            surfaceVariant = Color(0xFF18181D),
            onSurfaceVariant = Color(0xFFA1A1AA),
            outline = Color(0x26FFFFFF),
        )
    } else {
        lightColorScheme(
            primary = resolvedAccent,
            onPrimary = Color.White,
            background = Color(0xFFF8F8FA),
            onBackground = Color(0xFF09090B),
            surface = Color.White,
            onSurface = Color(0xFF09090B),
            surfaceVariant = Color(0xFFEEEEF2),
            onSurfaceVariant = Color(0xFF52525B),
            outline = Color(0x1F000000),
        )
    }

    val extended = if (useDark) {
        WaveChordExtendedColors(
            canvasBackground = if (isAmoled) Color.Black else Color(0xFF0A0A0D),
            surfaceElevated = if (isAmoled) Color(0xFF0D0D11) else Color(0xFF141419),
            glassSurface = Color(0xCC18181D),
            glassBorder = Color(0x26FFFFFF),
            subtleText = Color(0xFFA1A1AA),
            accent = resolvedAccent,
        )
    } else {
        WaveChordExtendedColors(
            canvasBackground = Color(0xFFF8F8FA),
            surfaceElevated = Color.White,
            glassSurface = Color(0xE6FFFFFF),
            glassBorder = Color(0x1A000000),
            subtleText = Color(0xFF52525B),
            accent = resolvedAccent,
        )
    }

    CompositionLocalProvider(LocalWaveChordColors provides extended) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = WaveChordTypography,
            content = content,
        )
    }
}
