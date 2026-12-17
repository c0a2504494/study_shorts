package com.studyshorts.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.View
import android.view.WindowManager
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebChromeClient
import android.webkit.WebViewClient
import android.util.Base64
import android.webkit.MimeTypeMap
import android.webkit.RenderProcessGoneDetail
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

class MainActivity : Activity() {

    companion object {
        const val RC_SIGN_IN = 1001
        const val RC_RECOVERABLE_AUTH = 1002
        const val RC_NOTIFICATIONS = 1003
        const val RC_FILE_CHOOSER = 1004
        const val PAGE_INDEX = "file:///android_asset/www/index.html"
        const val PAGE_SETUP = "file:///android_asset/www/setup.html"
    }

    private lateinit var webView: WebView
    private lateinit var auth: AuthManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("studyshorts", Context.MODE_PRIVATE) }

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val ttsQueue = ArrayDeque<PendingSpeech>()
    private var pendingReminderMinutes = -2
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var backCallback: OnBackInvokedCallback? = null
    private var rendererDeathCount = 0
    private var lastRendererDeathAt = 0L

    private data class PendingSpeech(val text: String, val lang: String, val rate: Float, val id: String)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        auth = AuthManager(this)

        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        window.attributes.layoutInDisplayCutoutMode =
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES

        webView = WebView(this)
        setContentView(webView)
        configureWebView()
        registerBackNavigation()
        handleShareIntent(intent)
        route()
    }

    private fun registerBackNavigation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val cb = OnBackInvokedCallback { handleBackPress() }
            backCallback = cb
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                cb,
            )
        }
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        handleBackPress()
    }

    private fun handleBackPress() {
        val currentUrl = webView.url ?: ""
        if (currentUrl.startsWith(PAGE_SETUP)) {
            if (auth.isSignedIn() && spreadsheetId().isNotEmpty()) {
                webView.loadUrl(PAGE_INDEX)
            } else {
                finish()
            }
            return
        }
        webView.evaluateJavascript(
            "(function(){try{return window.__handleAndroidBack?!!window.__handleAndroidBack():false;}catch(e){return false;}})()"
        ) { raw ->
            if (raw != "true") {
                finish()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShareIntent(intent)
    }

    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }
        webView.setBackgroundColor(Color.BLACK)
        webView.addJavascriptInterface(JsBridge(), "AndroidBridge")
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?,
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val picker = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "image/*"
                    if (params?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(Intent.createChooser(picker, "画像を選択"), RC_FILE_CHOOSER)
                    true
                } catch (e: Exception) {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = null
                    false
                }
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url?.toString() ?: return null
                if (!isDriveImageUrl(url)) return null
                return proxyDriveImage(url)
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                val now = SystemClock.elapsedRealtime()
                rendererDeathCount = if (now - lastRendererDeathAt < 60_000) rendererDeathCount + 1 else 1
                lastRendererDeathAt = now
                if (rendererDeathCount > 3) return false
                rebuildWebView()
                return true
            }
        }
    }

    /** Recreate the WebView after its renderer crashed or was killed. */
    private fun rebuildWebView() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        try { webView.destroy() } catch (_: Exception) { }
        webView = WebView(this)
        setContentView(webView)
        configureWebView()
        route()
    }

    /** Decide which local page to show: setup (sign-in / sheet pick) or the app. */
    private fun route() {
        if (!auth.isSignedIn() || spreadsheetId().isEmpty()) {
            webView.loadUrl(PAGE_SETUP)
        } else {
            webView.loadUrl(PAGE_INDEX)
        }
    }

    private fun spreadsheetId(): String = prefs.getString("spreadsheetId", "") ?: ""

    // ------------------------------------------------------------------
    // Drive image proxy: <img> tags can't send Authorization, so requests to
    // Drive thumbnail/image hosts are fetched natively with the OAuth token.
    // ------------------------------------------------------------------
    private fun isDriveImageUrl(url: String): Boolean {
        return url.startsWith("https://drive.google.com/thumbnail") ||
            url.startsWith("https://drive.usercontent.google.com/") ||
            url.startsWith("https://lh3.googleusercontent.com/d/")
    }

    private fun extractFileId(url: String): String? {
        val byId = Regex("[?&]id=([^&#]+)").find(url)?.groupValues?.get(1)
        if (!byId.isNullOrEmpty()) return byId
        val byPath = Regex("/d/([^/?#]+)").find(url)?.groupValues?.get(1)
        return if (byPath.isNullOrEmpty()) null else byPath
    }

    private fun proxyDriveImage(url: String, allowRetry: Boolean = true): WebResourceResponse? {
        val fileId = extractFileId(url) ?: return emptyResponse()
        return try {
            val token = auth.getAccessToken()
            val api = "https://www.googleapis.com/drive/v3/files/$fileId?alt=media&supportsAllDrives=true"
            val conn = URL(api).openConnection() as HttpURLConnection
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.connectTimeout = 15000
            conn.readTimeout = 30000
            conn.instanceFollowRedirects = true
            val code = conn.responseCode
            if (code == 401 && allowRetry) {
                conn.disconnect()
                try { auth.refreshAccessToken() } catch (_: Exception) { }
                return proxyDriveImage(url, false)
            }
            if (code !in 200..299) {
                conn.disconnect()
                return emptyResponse()
            }
            WebResourceResponse(
                conn.contentType ?: "image/*",
                conn.contentEncoding,
                code,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "*"),
                conn.inputStream,
            )
        } catch (e: Exception) {
            emptyResponse()
        }
    }

    private fun emptyResponse() = WebResourceResponse(
        "text/plain", "utf-8", 404, "Not Found",
        emptyMap(), ByteArrayInputStream(ByteArray(0)),
    )

    // ------------------------------------------------------------------
    // Native TTS — JS calls AndroidBridge.ttsSpeak/ttsCancel; completion is
    // reported back via window.__ttsOnEnd/__ttsOnError.
    // ------------------------------------------------------------------
    private fun ensureTts() {
        if (tts != null) return
        tts = TextToSpeech(applicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            while (ttsQueue.isNotEmpty()) speakNow(ttsQueue.removeFirst())
        }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = notifyTts("__ttsOnEnd", utteranceId)
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = notifyTts("__ttsOnError", utteranceId)
            override fun onError(utteranceId: String?, errorCode: Int) = notifyTts("__ttsOnError", utteranceId)
        })
    }

    private fun speakNow(req: PendingSpeech) {
        val engine = tts ?: return
        if (!ttsReady) { ttsQueue.addLast(req); return }
        engine.language = if (req.lang.startsWith("ja")) Locale.JAPANESE else Locale.US
        engine.setSpeechRate(req.rate.coerceIn(0.5f, 2.0f))
        engine.speak(req.text, TextToSpeech.QUEUE_FLUSH, Bundle(), req.id)
    }

    private fun notifyTts(callback: String, utteranceId: String?) {
        val id = utteranceId ?: return
        mainHandler.post {
            webView.evaluateJavascript("window.$callback && window.$callback('$id')", null)
        }
    }

    // On OS memory pressure, release JS-side preloaded images so the renderer
    // process shrinks before the OS decides to kill it — a renderer kill
    // previously left the app unresponsive.
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (!::webView.isInitialized) return
        if (level >= TRIM_MEMORY_UI_HIDDEN) {
            webView.evaluateJavascript("window.__ssReleaseImages && window.__ssReleaseImages()", null)
        }
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
            backCallback = null
        }
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    // ------------------------------------------------------------------
    // Share intents (ACTION_SEND): stash content in prefs; the WebView page
    // consumes it via AndroidBridge.consumePendingShare().
    // ------------------------------------------------------------------
    private fun handleShareIntent(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val type = intent.type ?: return
        val share = when {
            type.startsWith("text/") -> {
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.takeIf { it.isNotBlank() }
                    ?: return
                JSONObject().put("type", "text").put("text", text.trim())
            }
            type.startsWith("image/") -> {
                val uri = streamUri(intent) ?: return
                val path = cacheShareImage(uri, type) ?: return
                JSONObject().put("type", "image").put("path", path).put("mime", type)
            }
            else -> return
        }
        prefs.edit().putString("pendingShare", share.toString()).apply()
        notifyShareArrived()
    }

    private fun streamUri(intent: Intent): Uri? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }
    }

    private fun cacheShareImage(uri: Uri, mime: String): String? {
        return try {
            val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "img"
            val out = File(cacheDir, "shared_image.$ext")
            contentResolver.openInputStream(uri)?.use { input ->
                out.outputStream().use { input.copyTo(it) }
            } ?: return null
            out.absolutePath
        } catch (e: Exception) {
            null
        }
    }

    private fun notifyShareArrived() {
        mainHandler.post {
            webView.evaluateJavascript("window.__shareArrived && window.__shareArrived()", null)
        }
    }

    // ------------------------------------------------------------------
    // Daily reminder — JS stores "HH:mm" (or "" to disable) via
    // AndroidBridge.setReminder; alarms live in ReminderScheduler.
    // ------------------------------------------------------------------
    private fun applyReminder(time: String) {
        val minutes = parseReminderTime(time)
        if (minutes < 0) {
            ReminderScheduler.setTime(this, -1)
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED) {
            pendingReminderMinutes = minutes
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), RC_NOTIFICATIONS)
            return
        }
        ReminderScheduler.setTime(this, minutes)
    }

    private fun parseReminderTime(time: String): Int {
        val m = Regex("^(\\d{1,2}):(\\d{2})$").find(time.trim()) ?: return -1
        val h = m.groupValues[1].toIntOrNull() ?: return -1
        val min = m.groupValues[2].toIntOrNull() ?: return -1
        if (h !in 0..23 || min !in 0..59) return -1
        return h * 60 + min
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == RC_NOTIFICATIONS) {
            val pending = pendingReminderMinutes
            pendingReminderMinutes = -2
            if (pending >= 0 && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
                ReminderScheduler.setTime(this, pending)
            }
        }
    }

    // ------------------------------------------------------------------
    // Activity results
    // ------------------------------------------------------------------
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        when (requestCode) {
            RC_SIGN_IN -> {
                if (auth.handleSignInResult(data)) {
                    // Warm the token in the background; consent UI appears on
                    // first call if required, then route onward.
                    Thread {
                        try { auth.getAccessToken() } catch (_: Exception) { }
                        mainHandler.post { route() }
                    }.start()
                } else {
                    route()
                }
            }
            RC_RECOVERABLE_AUTH -> auth.onRecoverableAuthFinished()
            RC_FILE_CHOOSER -> {
                val uris = if (resultCode == RESULT_OK) {
                    val clip = data?.clipData
                    when {
                        clip != null && clip.itemCount > 0 -> {
                            val list = ArrayList<Uri>(clip.itemCount)
                            for (i in 0 until clip.itemCount) {
                                clip.getItemAt(i).uri?.let { list.add(it) }
                            }
                            if (list.isNotEmpty()) list.toTypedArray() else null
                        }
                        data?.data != null -> arrayOf(data!!.data!!)
                        else -> null
                    }
                } else {
                    null
                }
                filePathCallback?.onReceiveValue(uris)
                filePathCallback = null
            }
        }
    }

    // ------------------------------------------------------------------
    // JS bridge — methods run on a background thread and may block.
    // ------------------------------------------------------------------
    inner class JsBridge {
        @JavascriptInterface
        fun isSignedIn(): Boolean = auth.isSignedIn()

        @JavascriptInterface
        fun getAccountEmail(): String = auth.accountEmail()

        @JavascriptInterface
        fun getAccountName(): String = auth.accountName()

        @JavascriptInterface
        fun getLastSignInError(): String = auth.lastSignInError ?: ""

        @JavascriptInterface
        fun requestSignIn() {
            mainHandler.post {
                @Suppress("DEPRECATION")
                startActivityForResult(auth.signInIntent(), RC_SIGN_IN)
            }
        }

        @JavascriptInterface
        fun switchAccount() {
            mainHandler.post {
                auth.signOut {
                    prefs.edit().remove("spreadsheetId").apply()
                    @Suppress("DEPRECATION")
                    startActivityForResult(auth.signInIntent(), RC_SIGN_IN)
                }
            }
        }

        @JavascriptInterface
        fun signOut() {
            mainHandler.post {
                auth.signOut {
                    prefs.edit().remove("spreadsheetId").apply()
                    route()
                }
            }
        }

        @JavascriptInterface
        fun openSetup() {
            mainHandler.post { webView.loadUrl(PAGE_SETUP) }
        }

        @JavascriptInterface
        fun getRecentSpreadsheets(): String = prefs.getString("recentSpreadsheets", "[]") ?: "[]"

        @JavascriptInterface
        fun saveRecentSpreadsheets(json: String) {
            prefs.edit().putString("recentSpreadsheets", json).apply()
        }

        @JavascriptInterface
        fun getAccessToken(): String = auth.getAccessToken()

        @JavascriptInterface
        fun refreshAccessToken(): String = auth.refreshAccessToken()

        @JavascriptInterface
        fun getSpreadsheetId(): String = spreadsheetId()

        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun setSpreadsheetId(id: String) {
            prefs.edit().putString("spreadsheetId", id.trim()).apply()
        }

        @JavascriptInterface
        fun reloadApp() {
            mainHandler.post { route() }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            mainHandler.post {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun ttsSpeak(text: String, lang: String, rate: Float, id: String) {
            mainHandler.post {
                ensureTts()
                speakNow(PendingSpeech(text, lang, rate, id))
            }
        }

        @JavascriptInterface
        fun ttsCancel() {
            mainHandler.post { tts?.stop() }
        }

        @JavascriptInterface
        fun setReminder(time: String) {
            mainHandler.post { applyReminder(time) }
        }

        @JavascriptInterface
        fun getReminder(): String = ReminderScheduler.timeString(this@MainActivity)

        @JavascriptInterface
        fun consumePendingShare(): String {
            val raw = prefs.getString("pendingShare", "") ?: ""
            if (raw.isNotEmpty()) prefs.edit().remove("pendingShare").apply()
            return raw
        }

        @JavascriptInterface
        fun fetchImageBase64(url: String): String {
            return try {
                val conn = URL(url).openConnection() as HttpURLConnection
                conn.connectTimeout = 15000
                conn.readTimeout = 20000
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("User-Agent", "StudyShorts/1.0")
                val code = conn.responseCode
                if (code !in 200..299) {
                    conn.disconnect()
                    return "{\"ok\":false,\"error\":\"http_$code\"}"
                }
                val mime = (conn.contentType ?: "").substringBefore(';').trim()
                if (!mime.startsWith("image/")) {
                    conn.disconnect()
                    return "{\"ok\":false,\"error\":\"not_image\"}"
                }
                val bytes = conn.inputStream.readBytes()
                conn.disconnect()
                if (bytes.isEmpty() || bytes.size > 10 * 1024 * 1024) {
                    return "{\"ok\":false,\"error\":\"size\"}"
                }
                "{\"ok\":true,\"mime\":\"$mime\",\"base64\":\"" +
                    Base64.encodeToString(bytes, Base64.NO_WRAP) + "\"}"
            } catch (e: Exception) {
                "{\"ok\":false,\"error\":\"fetch\"}"
            }
        }

        @JavascriptInterface
        fun readFileBase64(path: String): String {
            return try {
                Base64.encodeToString(File(path).readBytes(), Base64.NO_WRAP)
            } catch (e: Exception) {
                ""
            }
        }
    }
}
