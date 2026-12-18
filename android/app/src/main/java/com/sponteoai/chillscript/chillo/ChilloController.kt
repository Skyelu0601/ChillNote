package com.sponteoai.chillscript.chillo

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.UUID

@Serializable data class ChilloSource(val number: Int, val noteId: String, val availability: String, val title: String, val excerpt: String, val platform: String? = null)
@Serializable data class ChilloTurn(val id: String, val request: String, val answer: String, val status: String, val errorCode: String? = null, val sources: List<ChilloSource> = emptyList(), val sourcesChanged: Boolean = false, val draftNoteId: String? = null) {
    val active get() = status == "queued" || status == "running"
}
@Serializable data class ChilloConversation(val id: String, val title: String, val pinnedIds: List<String> = emptyList())
@Serializable data class ChilloDetail(val id: String, val turns: List<ChilloTurn>, val pinnedIds: List<String>, val excludedIds: List<String>, val olderCursor: String? = null)
@Serializable data class ChilloHistory(val conversations: List<ChilloConversation>, val nextCursor: String? = null)
@Serializable data class ChilloLibrary(val total: Int, val available: Int, val indexed: Int, val pending: Int, val consentVersion: Int)
data class ChilloState(
    val conversationId: String? = null, val turns: List<ChilloTurn> = emptyList(), val history: List<ChilloConversation> = emptyList(),
    val library: ChilloLibrary? = null, val input: String = "", val submittingMessage: String? = null,
    val busy: Boolean = false, val loading: Boolean = false,
    val error: String? = null, val olderCursor: String? = null, val historyCursor: String? = null,
    val pinnedIds: List<String> = emptyList(), val submissionFailed: Boolean = false,
    val creditPromptEventId: String? = null,
) {
    val generating get() = turns.any { it.active }
    val needsConsent get() = library?.consentVersion != 1
    val contextNoteId get() = pinnedIds.firstOrNull()
}

interface ChilloDataSource {
    val json: Json
    suspend fun request(path: String, method: String = "GET", body: JsonObject? = null): JsonObject
}

class ChilloApi(private val tokenProvider: suspend () -> String?, private val baseUrl: String = "https://api.chillnoteai.com") : ChilloDataSource {
    class Failure(val code: String) : Exception(code)
    override val json = Json { ignoreUnknownKeys = true }
    override suspend fun request(path: String, method: String, body: JsonObject?): JsonObject {
        val token = tokenProvider() ?: throw Failure("UNAUTHORIZED")
        return withContext(Dispatchers.IO) {
            val connection = URL("$baseUrl/chillo$path").openConnection() as HttpURLConnection
            try {
                connection.requestMethod = method; connection.connectTimeout = 15000; connection.readTimeout = 30000
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Authorization", "Bearer $token")
                if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                }
                val success = connection.responseCode in 200..299
                val stream = if (success) connection.inputStream else connection.errorStream
                val result = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                val parsed = runCatching { json.parseToJsonElement(result).jsonObject }.getOrNull()
                if (!success) throw Failure(parsed?.get("error")?.jsonPrimitive?.contentOrNull ?: "REQUEST_FAILED")
                parsed ?: throw Failure("REQUEST_FAILED")
            } finally { connection.disconnect() }
        }
    }
}

class ChilloController(
    private val api: ChilloDataSource,
    contextNoteId: String? = null,
    private val hasAcceptedAppAIConsent: () -> Boolean = { false },
    private val ensureAppAIConsent: (suspend () -> Boolean)? = null,
    private val onServerConsentAccepted: () -> Unit = {},
    private val nowMillis: () -> Long = System::currentTimeMillis,
    private val reloadCooldownMillis: Long = 30_000L,
    private val pollFailureThreshold: Int = 3,
    private val prepareContext: suspend (String) -> Boolean = { false },
) {
    private val mutable = MutableStateFlow(ChilloState(pinnedIds = listOfNotNull(contextNoteId)))
    val state = mutable.asStateFlow()
    private var pending: Pair<String, String>? = null
    private var pendingConversationId: String? = null
    private var excludedIds = emptyList<String>()
    private var lastLoadedAtMillis: Long? = null
    fun input(text: String) { mutable.value = mutable.value.copy(input = text) }
    fun newConversation() {
        if (mutable.value.busy) return
        mutable.value = mutable.value.copy(conversationId = null, turns = emptyList(), input = "", error = null,
            olderCursor = null, pinnedIds = emptyList(), submissionFailed = false)
        excludedIds = emptyList(); pending = null; pendingConversationId = null
    }
    private suspend fun attempt(block: suspend () -> Unit) {
        try { block(); mutable.value = mutable.value.copy(error = null) }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (error: Exception) {
            val code = (error as? ChilloApi.Failure)?.code ?: "REQUEST_FAILED"
            mutable.value = mutable.value.copy(
                error = code,
                creditPromptEventId = if (code == "INSUFFICIENT_CREDITS") "attempt:${UUID.randomUUID()}" else mutable.value.creditPromptEventId,
            )
        }
    }
    suspend fun load(force: Boolean = false) {
        val lastAt = lastLoadedAtMillis
        if (!force && lastAt != null && mutable.value.library != null && nowMillis() - lastAt < reloadCooldownMillis) {
            return
        }
        mutable.value = mutable.value.copy(loading = true)
        try {
            attempt {
                val loadedLibrary = api.json.decodeFromJsonElement<ChilloLibrary>(api.request("/library"))
                mutable.value = mutable.value.copy(library = loadedLibrary)
                if (loadedLibrary.consentVersion == 1) {
                    onServerConsentAccepted()
                } else if (hasAcceptedAppAIConsent()) {
                    api.request("/consent", "PUT", buildJsonObject { put("version", 1) })
                    mutable.value = mutable.value.copy(library = api.json.decodeFromJsonElement(api.request("/library")))
                }
                history()
                lastLoadedAtMillis = nowMillis()
            }
        } finally { mutable.value = mutable.value.copy(loading = false) }
    }
    suspend fun consent(accept: Boolean) = attempt {
        api.request("/consent", "PUT", buildJsonObject { put("version", if (accept) 1 else 0) })
        mutable.value = mutable.value.copy(library = api.json.decodeFromJsonElement(api.request("/library")))
        refresh()
    }
    private suspend fun history(more: Boolean = false) {
        val suffix = if (more) mutable.value.historyCursor?.let { "?cursor=$it" }.orEmpty() else ""
        val result = api.json.decodeFromJsonElement<ChilloHistory>(api.request("/conversations$suffix"))
        mutable.value = mutable.value.copy(history = if (more) (mutable.value.history + result.conversations).distinctBy { it.id } else result.conversations, historyCursor = result.nextCursor)
    }
    suspend fun moreHistory() = attempt { history(true) }
    suspend fun open(id: String) {
        if (mutable.value.busy) return
        mutable.value = mutable.value.copy(busy = true)
        try {
            attempt {
                val detail = api.json.decodeFromJsonElement<ChilloDetail>(api.request("/conversations/$id"))
                mutable.value = mutable.value.copy(conversationId = id, turns = detail.turns, input = "",
                    olderCursor = detail.olderCursor, pinnedIds = detail.pinnedIds, submissionFailed = false)
                excludedIds = detail.excludedIds; pending = null; pendingConversationId = null
            }
        } finally { mutable.value = mutable.value.copy(busy = false) }
    }
    suspend fun send() {
        val current = mutable.value
        val message = current.input.trim()
        if (current.busy || current.generating || message.isEmpty() || message.length > 16000) return
        mutable.value = current.copy(busy = true)
        var stateBeforeSend: ChilloState? = null
        try {
            if (current.needsConsent && !hasAcceptedAppAIConsent()) {
                val accepted = ensureAppAIConsent?.invoke() == true
                if (!accepted) return
            }
            val snapshot = mutable.value
            stateBeforeSend = snapshot
            mutable.value = snapshot.copy(busy = true, submittingMessage = message, input = "", error = null, submissionFailed = false)
            if (mutable.value.needsConsent) {
                api.request("/consent", "PUT", buildJsonObject { put("version", 1) })
                mutable.value = mutable.value.copy(library = api.json.decodeFromJsonElement(api.request("/library")))
            }
            val id = ensureConversation()
            if (pending?.second != message) pending = UUID.randomUUID().toString() to message
            val turn = api.json.decodeFromJsonElement<ChilloTurn>(api.request("/conversations/$id/turns", "POST", buildJsonObject {
                put("id", pending!!.first); put("message", message); put("locale", Locale.getDefault().toLanguageTag())
            }))
            mutable.value = mutable.value.copy(
                turns = (mutable.value.turns + turn).distinctBy { it.id },
                submittingMessage = null,
                error = null,
            )
            pending = null
            runCatching { history() }
        } catch (cancelled: CancellationException) {
            stateBeforeSend?.let { before ->
                mutable.value = mutable.value.copy(input = restoreInput(before.input, mutable.value.input))
            }
            throw cancelled
        } catch (error: Exception) {
            val code = (error as? ChilloApi.Failure)?.code ?: "REQUEST_FAILED"
            stateBeforeSend?.let { before ->
                mutable.value = mutable.value.copy(
                    input = restoreInput(before.input, mutable.value.input),
                    error = code,
                    submissionFailed = true,
                    creditPromptEventId = if (code == "INSUFFICIENT_CREDITS") "send:${UUID.randomUUID()}" else mutable.value.creditPromptEventId,
                )
            }
        } finally { mutable.value = mutable.value.copy(busy = false, submittingMessage = null) }
    }

    private suspend fun ensureConversation(): String {
        mutable.value.conversationId?.let { return it }
        val id = pendingConversationId ?: UUID.randomUUID().toString().also { pendingConversationId = it }
        val contextNoteId = mutable.value.contextNoteId
        if (contextNoteId != null && !prepareContext(contextNoteId)) throw ChilloApi.Failure("CONTEXT_SYNC_FAILED")
        val created = api.json.decodeFromJsonElement<ChilloConversation>(api.request("/conversations", "POST", buildJsonObject {
            put("id", id)
            contextNoteId?.let { put("contextNoteId", it) }
        }))
        if (contextNoteId != null && created.pinnedIds.none { it.equals(contextNoteId, ignoreCase = true) }) {
            throw ChilloApi.Failure("CONTEXT_UNAVAILABLE")
        }
        mutable.value = mutable.value.copy(conversationId = id, pinnedIds = created.pinnedIds)
        pendingConversationId = null
        return id
    }

    private fun restoreInput(original: String, newer: String): String =
        if (newer.isEmpty()) original else "$original\n$newer"
    private suspend fun refresh() {
        val id = mutable.value.conversationId ?: return
        val previousById = mutable.value.turns.associateBy { it.id }
        val detail = api.json.decodeFromJsonElement<ChilloDetail>(api.request("/conversations/$id"))
        if (mutable.value.conversationId != id) return
        val ids = detail.turns.map { it.id }.toSet()
        val latest = detail.turns.lastOrNull()
        val newlyOutOfCredits = latest != null &&
            latest.errorCode == "INSUFFICIENT_CREDITS" &&
            previousById[latest.id]?.errorCode != "INSUFFICIENT_CREDITS"
        mutable.value = mutable.value.copy(
            turns = mutable.value.turns.filterNot { it.id in ids } + detail.turns,
            olderCursor = if (mutable.value.turns.size <= 40) detail.olderCursor else mutable.value.olderCursor,
            creditPromptEventId = if (newlyOutOfCredits) "turn:${latest?.id}:${UUID.randomUUID()}" else mutable.value.creditPromptEventId,
        )
    }
    suspend fun reload() = attempt { refresh() }
    suspend fun poll() {
        var consecutiveFailures = 0
        while (true) {
            delay(2000)
            if (mutable.value.generating && !mutable.value.busy) {
                try {
                    refresh()
                    mutable.value = mutable.value.copy(error = null)
                    consecutiveFailures = 0
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    consecutiveFailures += 1
                    if (consecutiveFailures >= pollFailureThreshold) {
                        val code = (error as? ChilloApi.Failure)?.code ?: "REQUEST_FAILED"
                        mutable.value = mutable.value.copy(error = code)
                    }
                }
            }
        }
    }
    suspend fun older() = attempt {
        val id = mutable.value.conversationId ?: return@attempt
        val cursor = mutable.value.olderCursor ?: return@attempt
        val detail = api.json.decodeFromJsonElement<ChilloDetail>(api.request("/conversations/$id?cursor=$cursor"))
        if (mutable.value.conversationId == id) mutable.value = mutable.value.copy(turns = (detail.turns + mutable.value.turns).distinctBy { it.id }, olderCursor = detail.olderCursor)
    }
    suspend fun delete(id: String) = attempt {
        api.request("/conversations/$id", "DELETE")
        mutable.value = mutable.value.copy(history = mutable.value.history.filterNot { it.id == id })
        if (mutable.value.conversationId == id) newConversation()
    }
    suspend fun action(action: String, turn: ChilloTurn): String? {
        val id = mutable.value.conversationId ?: return null
        if (mutable.value.busy) return null
        mutable.value = mutable.value.copy(busy = true)
        var noteId: String? = null
        try { attempt {
            val result = api.request("/conversations/$id/turns/${turn.id}/$action", "POST")
            noteId = result["noteId"]?.jsonPrimitive?.contentOrNull
            refresh()
        } } finally { mutable.value = mutable.value.copy(busy = false) }
        return noteId
    }
    suspend fun exclude(source: ChilloSource) {
        val id = mutable.value.conversationId ?: return
        if (mutable.value.busy || mutable.value.generating) return
        mutable.value = mutable.value.copy(busy = true)
        try {
            attempt {
                val updated = (excludedIds + source.noteId).distinct()
                val pins = mutable.value.pinnedIds.filterNot { it.equals(source.noteId, ignoreCase = true) }
                api.request("/conversations/$id", "PATCH", buildJsonObject {
                    put("pinnedIds", JsonArray(pins.map(::JsonPrimitive)))
                    put("excludedIds", JsonArray(updated.map(::JsonPrimitive)))
                })
                excludedIds = updated
                mutable.value = mutable.value.copy(pinnedIds = pins)
            }
        } finally { mutable.value = mutable.value.copy(busy = false) }
    }
}
