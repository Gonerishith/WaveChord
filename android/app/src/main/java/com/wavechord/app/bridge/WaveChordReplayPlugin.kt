package com.wavechord.app.bridge

import android.Manifest
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream

/**
 * Native Android Capacitor Plugin (`WaveChordReplay`) handling:
 * 1. Saving 1080x1920 Replay PNG posters into Android Photos / Gallery via MediaStore.
 * 2. Sharing Replay PNG posters via Android FileProvider content:// URI + system chooser.
 */
@CapacitorPlugin(
    name = "WaveChordReplay",
    permissions = [
        Permission(
            strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE],
            alias = "legacyStorage",
        ),
    ],
)
class WaveChordReplayPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun saveReplayPosterToGallery(call: PluginCall) {
        val rawBase64 = call.getString("base64Png") ?: ""
        if (rawBase64.isBlank()) {
            call.reject("Missing PNG image data.")
            return
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            getPermissionState("legacyStorage") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("legacyStorage", call, "handleLegacyStoragePermissionResult")
            return
        }

        performGallerySave(call)
    }

    @PermissionCallback
    private fun handleLegacyStoragePermissionResult(call: PluginCall) {
        if (getPermissionState("legacyStorage") == PermissionState.GRANTED) {
            performGallerySave(call)
        } else {
            call.reject("Storage permission is required on Android 9 or earlier to save images to Gallery.")
        }
    }

    private fun performGallerySave(call: PluginCall) {
        val rawBase64 = call.getString("base64Png") ?: ""
        val sanitizedFilename = sanitizePngFilename(call.getString("filename"))

        scope.launch {
            try {
                val pngBytes = withContext(Dispatchers.Default) {
                    decodePngBase64(rawBase64)
                }
                if (pngBytes.isEmpty()) {
                    call.reject("Invalid Replay PNG payload.")
                    return@launch
                }

                val savedUri = withContext(Dispatchers.IO) {
                    writePosterToGallery(pngBytes, sanitizedFilename)
                }

                call.resolve(
                    JSObject().apply {
                        put("saved", true)
                        put("filename", sanitizedFilename)
                        put("uri", savedUri.toString())
                    },
                )
            } catch (err: Exception) {
                call.reject(err.message ?: "Failed to save Replay poster to Gallery.", err)
            }
        }
    }

    @PluginMethod
    fun shareReplayPosterImage(call: PluginCall) {
        val rawBase64 = call.getString("base64Png") ?: ""
        if (rawBase64.isBlank()) {
            call.reject("Missing PNG image data.")
            return
        }
        val sanitizedFilename = sanitizePngFilename(call.getString("filename"))
        val title = call.getString("title")?.takeIf { it.isNotBlank() } ?: "Share WaveChord Replay"
        val text = call.getString("text")?.takeIf { it.isNotBlank() }

        scope.launch {
            try {
                val pngBytes = withContext(Dispatchers.Default) {
                    decodePngBase64(rawBase64)
                }
                if (pngBytes.isEmpty()) {
                    call.reject("Invalid Replay PNG payload.")
                    return@launch
                }

                val contentUri = withContext(Dispatchers.IO) {
                    val shareDir = File(context.cacheDir, "replay_posters")
                    if (!shareDir.exists()) {
                        shareDir.mkdirs()
                    }
                    // Keep cache tidy by removing older temporary Replay share files
                    shareDir.listFiles()?.forEach { old ->
                        if (old.isFile && System.currentTimeMillis() - old.lastModified() > 24 * 60 * 60 * 1000L) {
                            runCatching { old.delete() }
                        }
                    }
                    val targetFile = File(shareDir, sanitizedFilename)
                    FileOutputStream(targetFile).use { out ->
                        out.write(pngBytes)
                        out.flush()
                    }
                    FileProvider.getUriForFile(
                        context,
                        "${context.packageName}.fileprovider",
                        targetFile,
                    )
                }

                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "image/png"
                    putExtra(Intent.EXTRA_STREAM, contentUri)
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    if (text != null) {
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    clipData = ClipData.newRawUri(title, contentUri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }

                val chooser = Intent.createChooser(sendIntent, title).apply {
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }

                val hostActivity = activity
                if (hostActivity != null) {
                    hostActivity.startActivity(chooser)
                } else {
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(chooser)
                }

                call.resolve(
                    JSObject().apply {
                        put("shared", true)
                        put("filename", sanitizedFilename)
                        put("uri", contentUri.toString())
                    },
                )
            } catch (err: Exception) {
                call.reject(err.message ?: "Failed to open Android share sheet.", err)
            }
        }
    }

    private fun writePosterToGallery(pngBytes: ByteArray, filename: String): Uri {
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(
                    MediaStore.Images.Media.RELATIVE_PATH,
                    "${Environment.DIRECTORY_PICTURES}/WaveChord",
                )
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }

            val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val itemUri = resolver.insert(collection, values)
                ?: throw IllegalStateException("Unable to allocate MediaStore image entry.")

            try {
                resolver.openOutputStream(itemUri)?.use { out ->
                    out.write(pngBytes)
                    out.flush()
                } ?: throw IllegalStateException("Unable to open gallery output stream.")

                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(itemUri, values, null, null)
                return itemUri
            } catch (err: Exception) {
                runCatching { resolver.delete(itemUri, null, null) }
                throw err
            }
        }

        @Suppress("DEPRECATION")
        val picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        val appDir = File(picturesDir, "WaveChord")
        if (!appDir.exists() && !appDir.mkdirs()) {
            throw IllegalStateException("Unable to create Pictures/WaveChord directory.")
        }
        val destFile = File(appDir, filename)
        FileOutputStream(destFile).use { out ->
            out.write(pngBytes)
            out.flush()
        }
        MediaScannerConnection.scanFile(
            context,
            arrayOf(destFile.absolutePath),
            arrayOf("image/png"),
            null,
        )
        return Uri.fromFile(destFile)
    }

    private fun decodePngBase64(input: String): ByteArray {
        val commaIndex = input.indexOf(',')
        val payload = if (commaIndex >= 0 && input.substring(0, commaIndex).contains("base64")) {
            input.substring(commaIndex + 1)
        } else {
            input
        }
        return Base64.decode(payload.trim(), Base64.DEFAULT)
    }

    private fun sanitizePngFilename(raw: String?): String {
        val base = (raw ?: "wavechord-replay-poster.png")
            .trim()
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val withExt = if (base.endsWith(".png", ignoreCase = true)) base else "$base.png"
        return if (withExt.length > 96) {
            "${withExt.take(92)}.png"
        } else {
            withExt
        }
    }
}
