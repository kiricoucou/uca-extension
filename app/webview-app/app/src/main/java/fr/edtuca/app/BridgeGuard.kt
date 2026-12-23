package fr.edtuca.app

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

/** Pages qui portent le pont AndroidUCA : seules celles de l'application y sont affichées, jamais une page d'Internet. */
internal fun acceptsHtml(request: WebResourceRequest): Boolean =
    request.requestHeaders.any { it.key.equals("Accept", ignoreCase = true) && it.value.contains("text/html", ignoreCase = true) }

internal fun blockedPage(): WebResourceResponse =
    WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
