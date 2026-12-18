package com.sponteoai.chillscript.following

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.Locale

sealed interface FollowingError {
    data object Generic : FollowingError
    data object Unauthorized : FollowingError
    data class LimitReached(val limit: Int) : FollowingError
    data class FeedReason(val reason: String, val fallbackMessage: String?) : FollowingError
    data class ServerMessage(val message: String) : FollowingError
}

data class FollowingUiState(
    val channels: List<FollowedChannelItem> = emptyList(),
    val limit: Int = 5,
    val activeCount: Int = 0,
    val tier: String = "free",
    val isLoading: Boolean = false,
    val hasLoadError: Boolean = false,
    val checkingChannelIds: Set<String> = emptySet(),
    val episodesByChannelId: Map<String, List<FollowedEpisodeItem>> = emptyMap(),
    val loadingEpisodesChannelIds: Set<String> = emptySet(),
    val episodesLoadErrorByChannelId: Map<String, FollowingError> = emptyMap(),
    val transcribingEpisodeIds: Set<String> = emptySet(),
    val error: FollowingError? = null,
    val shouldPromptUpgrade: Boolean = false,
) {
    fun isFollowing(channelKey: String): Boolean =
        channels.any { it.channelKey == channelKey && it.enabled }

    fun channelMatchingSourceUrl(sourceUrl: String): FollowedChannelItem? {
        val normalized = sourceUrl.trim().lowercase(Locale.ROOT)
        if (normalized.isEmpty()) return null
        return channels.firstOrNull {
            it.sourceUrl.trim().lowercase(Locale.ROOT) == normalized ||
                it.feedUrl.trim().lowercase(Locale.ROOT) == normalized
        }
    }

    fun isFollowingSourceUrl(sourceUrl: String): Boolean =
        channelMatchingSourceUrl(sourceUrl)?.enabled == true
}

class FollowingController(
    private val api: FollowingDataSource,
    private val nowMillis: () -> Long = System::currentTimeMillis,
    private val contentLocaleProvider: () -> String = { Locale.getDefault().toLanguageTag() },
    private val reloadCooldownMillis: Long = 30_000L,
    private val transientRetryDelayMillis: Long = 800L,
    private val ensureAIConsent: suspend () -> Boolean = { true },
) {
    private val _state = MutableStateFlow(FollowingUiState())
    val state: StateFlow<FollowingUiState> = _state.asStateFlow()

    private var loadedUserId: String? = null
    private var lastLoadedAtMillis: Long? = null
    private var generation: Long = 0L
    private var inFlightLoad: CompletableDeferred<Unit>? = null
    private val resolvedChannelCache = mutableMapOf<String, String?>()

    fun reset() {
        generation += 1L
        inFlightLoad?.complete(Unit)
        inFlightLoad = null
        loadedUserId = null
        lastLoadedAtMillis = null
        resolvedChannelCache.clear()
        _state.value = FollowingUiState()
    }

    fun consumeUpgradePrompt() {
        _state.update { it.copy(shouldPromptUpgrade = false) }
    }

    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    suspend fun load(userId: String?, force: Boolean = false) {
        if (userId.isNullOrBlank()) {
            reset()
            return
        }
        val sameUser = loadedUserId == userId
        if (!sameUser) {
            generation += 1L
            inFlightLoad?.complete(Unit)
            inFlightLoad = null
            loadedUserId = userId
            lastLoadedAtMillis = null
            resolvedChannelCache.clear()
            _state.value = FollowingUiState()
        }
        inFlightLoad?.let { existing ->
            existing.await()
            return
        }
        val lastAt = lastLoadedAtMillis
        if (!force && sameUser && !_state.value.hasLoadError && lastAt != null && nowMillis() - lastAt < reloadCooldownMillis) {
            return
        }

        val requestGen = generation
        val gate = CompletableDeferred<Unit>()
        inFlightLoad = gate
        _state.update { it.copy(isLoading = true, hasLoadError = false) }
        try {
            var lastFailure: Exception? = null
            for (attempt in 0..1) {
                try {
                    val response = api.fetchList()
                    if (generation != requestGen) return
                    if (response.channels != _state.value.channels) resolvedChannelCache.clear()
                    lastLoadedAtMillis = nowMillis()
                    _state.update {
                        it.copy(
                            channels = response.channels,
                            limit = response.limit,
                            activeCount = response.activeCount,
                            tier = response.tier,
                            isLoading = false,
                            hasLoadError = false,
                        )
                    }
                    return
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    lastFailure = error
                    val shouldRetry = attempt == 0 && error !is FollowingApiException.Unauthorized && error !is FollowingApiException.ProRequired
                    if (shouldRetry && transientRetryDelayMillis > 0L) {
                        delay(transientRetryDelayMillis)
                        if (generation != requestGen) return
                        continue
                    }
                    break
                }
            }
            if (lastFailure != null && generation == requestGen) {
                _state.update {
                    it.copy(
                        isLoading = false,
                        hasLoadError = true,
                    )
                }
            }
        } finally {
            if (generation == requestGen) {
                if (inFlightLoad === gate) inFlightLoad = null
                _state.update { it.copy(isLoading = false) }
            }
            gate.complete(Unit)
        }
    }

    suspend fun searchPodcasts(query: String): List<PodcastSearchCandidate> {
        val trimmed = query.trim()
        if (trimmed.length < 2) return emptyList()
        return api.searchPodcasts(trimmed)
    }

    suspend fun resolveExistingChannelId(sourceUrl: String): String? {
        val normalized = sourceUrl.trim().lowercase(Locale.ROOT)
        if (normalized.isEmpty()) return null
        _state.value.channelMatchingSourceUrl(sourceUrl)?.let { local ->
            resolvedChannelCache[normalized] = local.id
            return local.id
        }
        if (resolvedChannelCache.containsKey(normalized)) {
            val cached = resolvedChannelCache[normalized]
            if (cached == null || _state.value.channels.any { it.id == cached }) {
                return cached
            }
            resolvedChannelCache.remove(normalized)
        }
        val requestGen = generation
        val resolved = runCatching { api.resolve(sourceUrl) }.getOrNull() ?: return null
        if (generation != requestGen) return null
        resolvedChannelCache[normalized] = resolved.existingChannelId
        return resolved.existingChannelId
    }

    fun cacheResolvedChannelId(sourceUrl: String, channelId: String?) {
        val normalized = sourceUrl.trim().lowercase(Locale.ROOT)
        if (normalized.isEmpty()) return
        resolvedChannelCache[normalized] = channelId
    }

    suspend fun followUrl(url: String, importLatest: Boolean): FollowCreateResponse? {
        val requestGen = generation
        return runMutation(requestGen) {
            api.followUrl(url.trim(), importLatest, contentLocaleProvider())
        }?.also { response ->
            if (generation == requestGen) {
                upsertChannel(response.channel)
                cacheResolvedChannelId(url, response.channel.id)
            }
        }
    }

    suspend fun followCandidate(
        candidate: PodcastSearchCandidate,
        importLatest: Boolean,
    ): FollowCreateResponse? {
        val requestGen = generation
        return runMutation(requestGen) {
            api.followCandidate(candidate, importLatest, contentLocaleProvider())
        }?.also { response ->
            if (generation == requestGen) {
                upsertChannel(response.channel)
            }
        }
    }

    suspend fun toggleEnabled(channel: FollowedChannelItem): Boolean {
        val requestGen = generation
        val updated = runMutation(requestGen) {
            api.setEnabled(channel.id, !channel.enabled)
        } ?: return false
        if (generation != requestGen) return false
        upsertChannel(updated)
        return true
    }

    suspend fun remove(channel: FollowedChannelItem): Boolean {
        val requestGen = generation
        val ok = runMutation(requestGen) {
            api.remove(channel.id)
            true
        } ?: return false
        if (generation != requestGen) return false
        resolvedChannelCache.entries.removeAll { it.value == channel.id }
        _state.update { current ->
            val remaining = current.channels.filterNot { it.id == channel.id }
            current.copy(
                channels = remaining,
                activeCount = remaining.count { it.enabled },
                episodesByChannelId = current.episodesByChannelId - channel.id,
                episodesLoadErrorByChannelId = current.episodesLoadErrorByChannelId - channel.id,
            )
        }
        return ok
    }

    suspend fun loadEpisodes(channelId: String, refresh: Boolean = false): FollowedEpisodesResponse? {
        if (channelId in _state.value.loadingEpisodesChannelIds) return null
        val requestGen = generation
        _state.update {
            it.copy(
                loadingEpisodesChannelIds = it.loadingEpisodesChannelIds + channelId,
                episodesLoadErrorByChannelId = it.episodesLoadErrorByChannelId - channelId,
            )
        }
        return try {
            val response = api.fetchEpisodes(channelId, refresh)
            if (generation != requestGen) return null
            upsertChannel(response.channel)
            _state.update {
                it.copy(
                    episodesByChannelId = it.episodesByChannelId + (channelId to response.episodes),
                    episodesLoadErrorByChannelId = it.episodesLoadErrorByChannelId - channelId,
                )
            }
            response
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (generation == requestGen) {
                val mapped = mapException(error)
                if (mapped != null) {
                    _state.update {
                        it.copy(episodesLoadErrorByChannelId = it.episodesLoadErrorByChannelId + (channelId to mapped))
                    }
                }
            }
            null
        } finally {
            if (generation == requestGen) {
                _state.update { it.copy(loadingEpisodesChannelIds = it.loadingEpisodesChannelIds - channelId) }
            }
        }
    }

    suspend fun transcribeEpisode(channelId: String, itemId: String): FollowedEpisodeTranscribeResponse? {
        if (itemId in _state.value.transcribingEpisodeIds) return null
        if (!ensureAIConsent()) return null
        val requestGen = generation
        _state.update { it.copy(transcribingEpisodeIds = it.transcribingEpisodeIds + itemId) }
        return try {
            val response = runMutation(requestGen) {
                api.transcribeEpisode(channelId, itemId, contentLocaleProvider())
            }
            if (generation == requestGen && response != null) {
                _state.update { current ->
                    val list = current.episodesByChannelId[channelId] ?: return@update current
                    val updated = list.map { if (it.id == itemId) response.episode else it }
                    current.copy(episodesByChannelId = current.episodesByChannelId + (channelId to updated))
                }
            }
            response
        } finally {
            if (generation == requestGen) {
                _state.update { it.copy(transcribingEpisodeIds = it.transcribingEpisodeIds - itemId) }
            }
        }
    }

    suspend fun checkNow(channel: FollowedChannelItem): FollowCheckResponse? {
        if (channel.id in _state.value.checkingChannelIds) return null
        val requestGen = generation
        _state.update { it.copy(checkingChannelIds = it.checkingChannelIds + channel.id) }
        return try {
            val response = runMutation(requestGen) { api.checkNow(channel.id) }
            if (generation == requestGen) {
                response?.channel?.let(::upsertChannel)
            }
            response
        } finally {
            if (generation == requestGen) {
                _state.update { it.copy(checkingChannelIds = it.checkingChannelIds - channel.id) }
            }
        }
    }

    private fun upsertChannel(channel: FollowedChannelItem) {
        resolvedChannelCache.entries.removeAll { it.value == null }
        _state.update { current ->
            val updated = buildList {
                var replaced = false
                for (existing in current.channels) {
                    if (existing.id == channel.id) {
                        add(channel)
                        replaced = true
                    } else {
                        add(existing)
                    }
                }
                if (!replaced) add(0, channel)
            }
            current.copy(
                channels = updated,
                activeCount = updated.count { it.enabled },
            )
        }
    }

    private fun mapException(error: Exception): FollowingError? = when (error) {
        is FollowingApiException.ProRequired -> {
            _state.update { it.copy(shouldPromptUpgrade = true) }
            null
        }
        is FollowingApiException.LimitReached -> FollowingError.LimitReached(error.limit)
        is FollowingApiException.Unauthorized -> FollowingError.Unauthorized
        is FollowingApiException.FeedReason -> FollowingError.FeedReason(error.reason, error.fallbackMessage)
        is FollowingApiException.ServerMessage -> FollowingError.ServerMessage(error.serverMessage)
        else -> FollowingError.Generic
    }

    private suspend fun <T> runMutation(requestGen: Long, block: suspend () -> T): T? {
        return try {
            _state.update { it.copy(error = null) }
            block()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (generation == requestGen) {
                mapException(error)?.let { mapped ->
                    _state.update { it.copy(error = mapped) }
                }
            }
            null
        }
    }
}
