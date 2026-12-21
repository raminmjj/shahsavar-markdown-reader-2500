package ir.markdownreader.openwith

import android.app.Activity
import android.content.Intent
import android.provider.OpenableColumns
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

@TauriPlugin
class MarkdownPlugin(private val host: Activity) : Plugin(host) {
    private val pending = AtomicReference<Intent?>(host.intent.takeIf { it.action == Intent.ACTION_VIEW })
    private var view: WebView? = null

    override fun load(webView: WebView) {
        view = webView
    }

    override fun onNewIntent(intent: Intent) {
        if (intent.action != Intent.ACTION_VIEW) return
        pending.set(intent)
        // The script is constant. File names and content travel through Tauri IPC.
        view?.let { web ->
            web.post { web.evaluateJavascript("window.dispatchEvent(new Event('markdown-intent'))", null) }
        }
    }

    @Command
    fun statusBarInset(invoke: Invoke) {
        val web = view ?: run {
            invoke.resolveObject(0)
            return
        }
        val light = invoke.getArgs().optBoolean("light")
        web.post {
            WindowCompat.getInsetsController(host.window, web).isAppearanceLightStatusBars = light
            val safeTop = ViewCompat.getRootWindowInsets(web)
                ?.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())
                ?.top ?: 0
            val content = IntArray(2)
            val root = IntArray(2)
            web.getLocationOnScreen(content)
            web.rootView.getLocationOnScreen(root)
            val overlap = (root[1] + safeTop - content[1]).coerceAtLeast(0)
            invoke.resolveObject(overlap / web.resources.displayMetrics.density.toDouble())
        }
    }

    @Command
    fun takeDocument(invoke: Invoke) {
        val request = pending.getAndSet(null)
        if (request == null) {
            invoke.resolveObject(emptyList<String>())
            return
        }
        thread(name = "markdown-open") {
            try {
                val uri = requireNotNull(request.data)
                require(uri.scheme == "content" && uri.authority != host.packageName + ".fileprovider")
                val resolver = host.contentResolver
                val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    ?.use { cursor ->
                        val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (index >= 0 && cursor.moveToFirst()) cursor.getString(index) else null
                    } ?: uri.lastPathSegment?.substringAfterLast('/') ?: ""
                if (!name.endsWith(".md", true) && !name.endsWith(".markdown", true)) {
                    invoke.resolveObject(listOf("unsupported_file"))
                    return@thread
                }
                val source = requireNotNull(resolver.openInputStream(uri)).bufferedReader().use { reader ->
                    val result = StringBuilder()
                    val buffer = CharArray(8192)
                    while (true) {
                        val count = reader.read(buffer)
                        if (count < 0) break
                        require(result.length + count <= 8 * 1024 * 1024)
                        result.append(buffer, 0, count)
                    }
                    result.toString().removePrefix("\uFEFF")
                }
                invoke.resolveObject(listOf(name, source))
            } catch (_: Exception) {
                invoke.reject("Could not read the selected document")
            }
        }
    }
}
