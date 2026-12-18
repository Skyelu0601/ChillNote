package com.sponteoai.chillscript.following

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale

@Serializable
data class FollowedChannelItem(
    val id: String,
    val platform: String,
    val channelKey: String,
    val title: String,
    val authorName: String? = null,
    val feedUrl: String,
    val sourceUrl: String,
    val artworkUrl: String? = null,
    val enabled: Boolean = true,
    val contentLocale: String = "en",
    val lastSeenItemTitle: String? = null,
    val lastSeenPublishedAt: String? = null,
    val lastCheckedAt: String? = null,
    val lastImportedAt: String? = null,
    val lastErrorCode: String? = null,
    val newEpisodeCount: Int = 0,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class FollowedEpisodeItem(
    val id: String,
    val itemKey: String,
    val title: String,
    val description: String? = null,
    val url: String = "",
    val publishedAt: String? = null,
    val durationSec: Int? = null,
    val thumbnailUrl: String? = null,
    val hasFreeTranscript: Boolean = false,
    val isNew: Boolean = false,
    val status: String = "available",
    val noteId: String? = null,
    val errorCode: String? = null,
)

@Serializable
data class FollowedEpisodesResponse(
    val channel: FollowedChannelItem,
    val episodes: List<FollowedEpisodeItem> = emptyList(),
    val refreshErrorCode: String? = null,
)

@Serializable
data class FollowedEpisodeTranscribeResponse(
    val episode: FollowedEpisodeItem,
    val noteId: String,
    val queued: Boolean = false,
    val alreadyExists: Boolean = false,
)

@Serializable
data class PodcastSearchCandidate(
    val platform: String = "podcast",
    val channelKey: String,
    val collectionId: String,
    val title: String,
    val authorName: String? = null,
    val feedUrl: String,
    val sourceUrl: String,
    val artworkUrl: String? = null,
)

@Serializable
data class FollowingListResponse(
    val channels: List<FollowedChannelItem> = emptyList(),
    val limit: Int = 5,
    val activeCount: Int = 0,
    val tier: String = "free",
)

@Serializable
data class PodcastSearchResponse(
    val results: List<PodcastSearchCandidate> = emptyList(),
)

@Serializable
data class FollowCreateResponse(
    val channel: FollowedChannelItem,
    val importedLatest: Boolean = false,
    val noteId: String? = null,
    val importErrorCode: String? = null,
)

@Serializable
data class FollowUpdateResponse(
    val channel: FollowedChannelItem,
)

@Serializable
data class FollowCheckResponse(
    val checked: Boolean = false,
    val imported: Boolean = false,
    val newCount: Int = 0,
    val noteId: String? = null,
    val latestTitle: String? = null,
    val errorCode: String? = null,
    val channel: FollowedChannelItem? = null,
)

@Serializable
data class FollowResolveResponse(
    val isFollowing: Boolean = false,
    val existingChannelId: String? = null,
)

sealed class FollowingApiException(message: String) : Exception(message) {
    class Unauthorized : FollowingApiException("UNAUTHORIZED")
    class ProRequired : FollowingApiException("PRO_REQUIRED")
    class LimitReached(val limit: Int, val tier: String) : FollowingApiException("FOLLOW_LIMIT_REACHED")
    class FeedReason(val reason: String, val fallbackMessage: String?) : FollowingApiException(fallbackMessage ?: reason)
    class ServerMessage(val serverMessage: String) : FollowingApiException(serverMessage)
    class RequestFailed : FollowingApiException("REQUEST_FAILED")
}

interface FollowingDataSource {
    suspend fun fetchList(): FollowingListResponse
    suspend fun searchPodcasts(query: String): List<PodcastSearchCandidate>
    suspend fun resolve(url: String): FollowResolveResponse = FollowResolveResponse()
    suspend fun followUrl(url: String, importLatest: Boolean, contentLocale: String): FollowCreateResponse
    suspend fun followCandidate(
        candidate: PodcastSearchCandidate,
        importLatest: Boolean,
        contentLocale: String,
    ): FollowCreateResponse
    suspend fun setEnabled(id: String, enabled: Boolean): FollowedChannelItem
    suspend fun remove(id: String)
    suspend fun checkNow(id: String): FollowCheckResponse
    suspend fun fetchEpisodes(channelId: String, refresh: Boolean = false): FollowedEpisodesResponse =
        throw UnsupportedOperationException("fetchEpisodes not implemented")
    suspend fun transcribeEpisode(
        channelId: String,
        itemId: String,
        contentLocale: String,
    ): FollowedEpisodeTranscribeResponse =
        throw UnsupportedOperationException("transcribeEpisode not implemented")
}

class FollowingApi(
    private val tokenProvider: suspend () -> String?,
    private val baseUrl: String = "https://api.chillnoteai.com",
    private val acceptLanguageProvider: () -> String = { Locale.getDefault().toLanguageTag() },
) : FollowingDataSource {
    private val json = Json { ignoreUnknownKeys = true }

    private suspend fun request(
        path: String,
        method: String = "GET",
        body: JsonObject? = null,
    ): String {
        val token = tokenProvider() ?: throw FollowingApiException.Unauthorized()
        return withContext(Dispatchers.IO) {
            val connection = URL("${baseUrl.trimEnd('/')}$path").openConnection() as HttpURLConnection
            try {
                connection.requestMethod = method
                connection.connectTimeout = 15_000
                connection.readTimeout = 20_000
                connection.setRequestProperty("Authorization", "Bearer $token")
                val language = acceptLanguageProvider().trim()
                if (language.isNotEmpty()) {
                    connection.setRequestProperty("Accept-Language", language)
                }
                if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                }
                val code = connection.responseCode
                val stream = if (code in 200..299) connection.inputStream else connection.errorStream
                val payload = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                if (code in 200..299) return@withContext payload
                if (code == 401) throw FollowingApiException.Unauthorized()

                val parsed = runCatching { json.parseToJsonElement(payload).jsonObject }.getOrNull()
                val errorCode = parsed?.get("error")?.jsonPrimitive?.contentOrNull
                when (errorCode) {
                    "pro_required" -> throw FollowingApiException.ProRequired()
                    "follow_limit_reached" -> {
                        val limit = parsed["limit"]?.jsonPrimitive?.intOrNull ?: 5
                        val tier = parsed["tier"]?.jsonPrimitive?.contentOrNull ?: "free"
                        throw FollowingApiException.LimitReached(limit, tier)
                    }
                    else -> {
                        val serverMessage = parsed?.get("message")?.jsonPrimitive?.contentOrNull
                        val reason = parsed?.get("reason")?.jsonPrimitive?.contentOrNull
                        if (!reason.isNullOrBlank()) {
                            throw FollowingApiException.FeedReason(reason, serverMessage)
                        }
                        if (!serverMessage.isNullOrBlank()) {
                            throw FollowingApiException.ServerMessage(serverMessage)
                        }
                        throw FollowingApiException.RequestFailed()
                    }
                }
            } finally {
                connection.disconnect()
            }
        }
    }

    override suspend fun fetchList(): FollowingListResponse =
        json.decodeFromString(FollowingListResponse.serializer(), request("/following"))

    override suspend fun searchPodcasts(query: String): List<PodcastSearchCandidate> {
        val encoded = URLEncoder.encode(query.trim(), Charsets.UTF_8.name())
        val response = json.decodeFromString(
            PodcastSearchResponse.serializer(),
            request("/following/search?q=$encoded"),
        )
        return response.results
    }

    override suspend fun resolve(url: String): FollowResolveResponse {
        val body = buildJsonObject { put("url", url) }
        return json.decodeFromString(
            FollowResolveResponse.serializer(),
            request("/following/resolve", method = "POST", body = body),
        )
    }

    override suspend fun followUrl(
        url: String,
        importLatest: Boolean,
        contentLocale: String,
    ): FollowCreateResponse {
        val body = buildJsonObject {
            put("url", url)
            put("importLatest", importLatest)
            put("contentLocale", contentLocale)
        }
        return json.decodeFromString(
            FollowCreateResponse.serializer(),
            request("/following", method = "POST", body = body),
        )
    }

    override suspend fun followCandidate(
        candidate: PodcastSearchCandidate,
        importLatest: Boolean,
        contentLocale: String,
    ): FollowCreateResponse {
        val channelObj = buildJsonObject {
            put("platform", candidate.platform)
            put("channelKey", candidate.channelKey)
            put("title", candidate.title)
            put("feedUrl", candidate.feedUrl)
            put("sourceUrl", candidate.sourceUrl)
            candidate.authorName?.let { put("authorName", it) }
            candidate.artworkUrl?.let { put("artworkUrl", it) }
        }
        val body = buildJsonObject {
            put("channel", channelObj)
            put("importLatest", importLatest)
            put("contentLocale", contentLocale)
        }
        return json.decodeFromString(
            FollowCreateResponse.serializer(),
            request("/following", method = "POST", body = body),
        )
    }

    override suspend fun setEnabled(id: String, enabled: Boolean): FollowedChannelItem {
        val body = buildJsonObject { put("enabled", enabled) }
        val response = json.decodeFromString(
            FollowUpdateResponse.serializer(),
            request("/following/$id", method = "PATCH", body = body),
        )
        return response.channel
    }

    override suspend fun remove(id: String) {
        request("/following/$id", method = "DELETE")
    }

    override suspend fun checkNow(id: String): FollowCheckResponse =
        json.decodeFromString(
            FollowCheckResponse.serializer(),
            request("/following/$id/check", method = "POST"),
        )

    override suspend fun fetchEpisodes(channelId: String, refresh: Boolean): FollowedEpisodesResponse {
        val suffix = if (refresh) "?refresh=1" else ""
        return json.decodeFromString(
            FollowedEpisodesResponse.serializer(),
            request("/following/$channelId/episodes$suffix"),
        )
    }

    override suspend fun transcribeEpisode(
        channelId: String,
        itemId: String,
        contentLocale: String,
    ): FollowedEpisodeTranscribeResponse {
        val body = buildJsonObject { put("contentLocale", contentLocale) }
        return json.decodeFromString(
            FollowedEpisodeTranscribeResponse.serializer(),
            request("/following/$channelId/episodes/$itemId/transcribe", method = "POST", body = body),
        )
    }
}
