package com.sponteoai.chillscript.chillo

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class ChilloControllerTest {
    private class FakeApi(var consent: Int = 1) : ChilloDataSource {
        override val json = Json { ignoreUnknownKeys = true }
        var failFirstSend = false
        var sendStarted: CompletableDeferred<Unit>? = null
        var sendGate: CompletableDeferred<Unit>? = null
        var historyStarted: CompletableDeferred<Unit>? = null
        var historyGate: CompletableDeferred<Unit>? = null
        var acknowledgeContext = true
        var restoredPins = emptyList<String>()
        val created = mutableListOf<JsonObject>()
        val sent = mutableListOf<JsonObject>()
        override suspend fun request(path: String, method: String, body: JsonObject?): JsonObject = when {
            path == "/library" -> json.parseToJsonElement("""{"total":1,"available":1,"indexed":0,"pending":0,"consentVersion":$consent}""").jsonObject
            path == "/consent" && method == "PUT" -> {
                consent = body?.get("version")?.jsonPrimitive?.int ?: consent
                buildJsonObject { put("consentVersion", consent) }
            }
            path == "/conversations" && method == "GET" -> {
                historyStarted?.complete(Unit)
                historyGate?.await()
                buildJsonObject { put("conversations", JsonArray(emptyList())) }
            }
            path == "/conversations" -> {
                val creation = requireNotNull(body)
                created += creation
                buildJsonObject {
                    put("id", creation.getValue("id")); put("title", "")
                    val pins = listOfNotNull(creation["contextNoteId"].takeIf { acknowledgeContext })
                    put("pinnedIds", JsonArray(pins))
                }
            }
            path.endsWith("/turns") -> {
                sent += body!!
                sendStarted?.complete(Unit)
                sendGate?.await()
                if (failFirstSend && sent.size == 1) throw ChilloApi.Failure("REQUEST_FAILED")
                buildJsonObject { put("id", body.getValue("id")); put("request", body.getValue("message")); put("answer", ""); put("status", "queued") }
            }
            path.startsWith("/conversations/") && method == "GET" -> buildJsonObject {
                put("id", path.substringAfterLast('/'))
                put("turns", JsonArray(sent.map { message -> buildJsonObject {
                    put("id", message.getValue("id")); put("request", message.getValue("message"))
                    put("answer", "Completed answer"); put("status", "completed")
                } }))
                put("pinnedIds", JsonArray(restoredPins.map(::JsonPrimitive)))
                put("excludedIds", JsonArray(emptyList()))
            }
            else -> error("Unexpected test request: $path")
        }
    }

    @Test fun openingAndTypingNeverOptInOrSendAutomatically() = runBlocking {
        val api = FakeApi(consent = 0)
        val controller = ChilloController(api)
        controller.load(); controller.input("Create something"); controller.send()
        assertTrue(controller.state.value.needsConsent)
        assertTrue(api.sent.isEmpty())
    }

    @Test fun acceptedAppConsentSyncsServerConsentAutomaticallyOnLoad() = runBlocking {
        val api = FakeApi(consent = 0)
        val controller = ChilloController(api, hasAcceptedAppAIConsent = { true })
        controller.load()
        assertFalse(controller.state.value.needsConsent)
        assertEquals(1, api.consent)
    }

    @Test fun unifiedAppConsentPromptEnablesChilloAndSendsMessage() = runBlocking {
        val api = FakeApi(consent = 0)
        var promptCount = 0
        val controller = ChilloController(
            api = api,
            hasAcceptedAppAIConsent = { promptCount > 0 },
            ensureAppAIConsent = { promptCount++; true },
        )
        controller.load()
        assertTrue(controller.state.value.needsConsent)
        controller.input("Create something")
        controller.send()
        assertEquals(1, promptCount)
        assertFalse(controller.state.value.needsConsent)
        assertEquals(1, api.sent.size)
    }

    @Test fun failedSubmissionRetriesWithSameIdAndPreservesInput() = runBlocking {
        val api = FakeApi().apply { failFirstSend = true }
        val controller = ChilloController(api)
        controller.load(); controller.input("  Write a script  "); controller.send()
        assertEquals("  Write a script  ", controller.state.value.input)
        assertFalse(controller.state.value.busy)
        controller.send()
        assertEquals(2, api.sent.size)
        assertEquals(api.sent[0]["id"], api.sent[1]["id"])
        assertEquals("Write a script", api.sent[1]["message"]!!.jsonPrimitive.content)
        assertEquals("", controller.state.value.input)
        assertTrue(controller.state.value.generating)
        controller.input("Follow-up"); controller.send()
        assertEquals(2, api.sent.size)
    }

    @Test fun sendingShowsMessageBeforeNetworkResponds() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val gate = CompletableDeferred<Unit>()
        val api = FakeApi().apply { sendStarted = started; sendGate = gate }
        val controller = ChilloController(api)
        controller.load()
        controller.input("Write a script")
        val sending = launch { controller.send() }
        started.await()
        assertEquals("Write a script", controller.state.value.submittingMessage)
        assertEquals("", controller.state.value.input)
        assertTrue(controller.state.value.busy)
        gate.complete(Unit)
        sending.join()
        assertNull(controller.state.value.submittingMessage)
        assertEquals("Write a script", controller.state.value.turns.single().request)
    }

    @Test fun acceptedTurnReplacesSendingBubbleBeforeHistoryRefresh() = runBlocking {
        val historyStarted = CompletableDeferred<Unit>()
        val historyGate = CompletableDeferred<Unit>()
        val api = FakeApi()
        val controller = ChilloController(api)
        controller.load()
        api.historyStarted = historyStarted
        api.historyGate = historyGate
        controller.input("hi")
        val sending = launch { controller.send() }
        historyStarted.await()
        assertEquals("hi", controller.state.value.turns.single().request)
        assertNull(controller.state.value.submittingMessage)
        historyGate.complete(Unit)
        sending.join()
    }

    @Test fun failedSendKeepsTextTypedDuringSubmission() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val gate = CompletableDeferred<Unit>()
        val api = FakeApi().apply { failFirstSend = true; sendStarted = started; sendGate = gate }
        val controller = ChilloController(api)
        controller.load()
        controller.input("First idea")
        val sending = launch { controller.send() }
        started.await()
        controller.input("Next idea")
        gate.complete(Unit)
        sending.join()
        assertEquals("First idea\nNext idea", controller.state.value.input)
        assertNull(controller.state.value.submittingMessage)
    }

    @Test fun aNewConversationResetsLocalScopeAndPendingMessage() = runBlocking {
        val api = FakeApi()
        val controller = ChilloController(api)
        controller.load(); controller.input("First"); controller.send()
        val first = controller.state.value.conversationId
        controller.newConversation()
        assertNull(controller.state.value.conversationId)
        assertTrue(controller.state.value.turns.isEmpty())
        controller.input("Second"); controller.send()
        assertNotEquals(first, controller.state.value.conversationId)
    }

    @Test fun scopedChatSyncsOnFirstSendAndRetainsItsContextOnFollowUpsAndHistory() = runBlocking {
        val api = FakeApi()
        val prepared = mutableListOf<String>()
        val controller = ChilloController(api, contextNoteId = "Note-1") { prepared += it; true }
        controller.load()
        assertEquals("Note-1", controller.state.value.contextNoteId)
        assertTrue(prepared.isEmpty())
        assertTrue(api.created.isEmpty())

        controller.input("Summarize this")
        controller.send()
        val conversationId = requireNotNull(controller.state.value.conversationId)
        assertEquals(listOf("Note-1"), prepared)
        assertEquals("Note-1", api.created.single().getValue("contextNoteId").jsonPrimitive.content)
        api.restoredPins = listOf("note-1")
        controller.reload()
        controller.input("Make it shorter")
        controller.send()
        assertEquals(2, api.sent.size)
        assertEquals(1, api.created.size)
        assertEquals(1, prepared.size)

        controller.newConversation()
        assertNull(controller.state.value.contextNoteId)
        controller.open(conversationId)
        assertEquals("note-1", controller.state.value.contextNoteId)
    }

    @Test fun unconfirmedNoteContextNeverSendsAnUnscopedQuestionAndCanRetry() = runBlocking {
        val api = FakeApi().apply { acknowledgeContext = false }
        val controller = ChilloController(api, contextNoteId = "note-1") { true }
        controller.load()
        controller.input("Use this note")
        controller.send()
        assertNull(controller.state.value.conversationId)
        assertEquals("CONTEXT_UNAVAILABLE", controller.state.value.error)
        assertEquals("Use this note", controller.state.value.input)
        assertTrue(controller.state.value.submissionFailed)
        assertTrue(api.sent.isEmpty())

        api.acknowledgeContext = true
        controller.send()
        assertEquals(api.created[0]["id"], api.created[1]["id"])
        assertNotNull(controller.state.value.conversationId)
        assertEquals(1, api.sent.size)
    }

    @Test fun failedNoteSyncKeepsTheQuestionAndDefersConversationCreation() = runBlocking {
        val api = FakeApi()
        val controller = ChilloController(api, contextNoteId = "note-1") { false }
        controller.load()
        controller.input("Use this note")
        controller.send()
        assertEquals("CONTEXT_SYNC_FAILED", controller.state.value.error)
        assertEquals("Use this note", controller.state.value.input)
        assertTrue(api.created.isEmpty())
        assertTrue(api.sent.isEmpty())
    }
}
