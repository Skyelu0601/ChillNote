import Foundation
import Combine
import UIKit

@MainActor
final class AppRatingService: ObservableObject {
    static let shared = AppRatingService()

    private enum Trigger: String {
        case linkImport = "link_import"
        case voiceNote = "voice_note"
        case teleprompterVideo = "teleprompter_video"
        case scriptCopy = "script_copy"
        case scriptShare = "script_share"

        var canPresentInNote: Bool {
            self != .linkImport && self != .voiceNote
        }
    }

    private struct Invitation {
        let id = UUID()
        let noteID: UUID
        let userID: String
        let trigger: Trigger
    }

    private let defaults: UserDefaults
    private let successfulEventCountKey = "app_rating.successful_event_count"
    private let legacySuccessfulVoiceNoteCountKey = "app_rating.successful_voice_note_count"
    private let didMigrateLegacyVoiceNoteCountKey = "app_rating.did_migrate_legacy_voice_note_count"
    private let hasTriggeredPromptKey = "app_rating.has_triggered_prompt"
    private let promptAttemptDatesKey = "app_rating.prompt_attempt_dates"
    private let lastPromptEventCountKey = "app_rating.last_prompt_event_count"
    private let didMigratePromptScheduleKey = "app_rating.did_migrate_prompt_schedule"
    private let countedLinkImportNoteIDsKey = "app_rating.counted_link_import_note_ids"
    private let pendingTranscriptNoteIDsKey = "app_rating.pending_transcript_note_ids"
    private let countedOutcomeKeysKey = "app_rating.counted_outcome_keys"

    @Published private var invitation: Invitation?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func registerSuccessfulVoiceNoteSave(noteID: UUID, now: Date = Date()) {
        guard countOutcomeOnce("voice:\(noteID.uuidString)") else { return }
        registerSuccessfulTranscript(noteID: noteID, trigger: .voiceNote, now: now)
    }

    func registerSuccessfulLinkImportCompletion(noteID: UUID, now: Date = Date()) {
        var countedNoteIDs = countedLinkImportNoteIDs
        let noteIDString = noteID.uuidString
        guard countedNoteIDs.insert(noteIDString).inserted else { return }

        countedLinkImportNoteIDs = countedNoteIDs
        registerSuccessfulTranscript(noteID: noteID, trigger: .linkImport, now: now)
    }

    private func registerSuccessfulTranscript(noteID: UUID, trigger: Trigger, now: Date) {
        guard let attemptIndex = registerSuccessfulEvent(at: now) else { return }
        let wasPending = !pendingTranscriptNoteIDs.isEmpty
        pendingTranscriptNoteIDs.insert(noteID.uuidString)
        if !wasPending {
            captureEligibility(trigger: trigger, attemptIndex: attemptIndex)
        }
    }

    func transcriptDismissed(noteID: UUID, userID: String, isLinkImport: Bool, now: Date = Date()) {
        if isLinkImport {
            // A notification can open the result before Home has scanned the synced import.
            registerSuccessfulLinkImportCompletion(noteID: noteID, now: now)
        }
        guard pendingTranscriptNoteIDs.contains(noteID.uuidString) else { return }
        if let invitation, invitation.noteID == noteID, invitation.userID == userID { return }

        invitation = Invitation(noteID: noteID, userID: userID, trigger: isLinkImport ? .linkImport : .voiceNote)
    }

    func registerSuccessfulVideoSave(videoID: String, noteID: UUID, userID: String, now: Date = Date()) {
        registerSuccessfulOutcome("video:\(videoID)", noteID: noteID, userID: userID, trigger: .teleprompterVideo, now: now)
    }

    func registerSuccessfulScriptUse(noteID: UUID, userID: String, wasShared: Bool, now: Date = Date()) {
        let trigger: Trigger = wasShared ? .scriptShare : .scriptCopy
        registerSuccessfulOutcome("script:\(noteID.uuidString)", noteID: noteID, userID: userID, trigger: trigger, now: now)
    }

    private func registerSuccessfulOutcome(_ key: String, noteID: UUID, userID: String, trigger: Trigger, now: Date) {
        guard countOutcomeOnce(key), let attemptIndex = registerSuccessfulEvent(at: now) else { return }
        invitation = Invitation(noteID: noteID, userID: userID, trigger: trigger)
        captureEligibility(trigger: trigger, attemptIndex: attemptIndex)
    }

    func invitationID(for userID: String?, inNote noteID: UUID? = nil) -> UUID? {
        guard let invitation, invitation.userID == userID else { return nil }
        if let noteID, invitation.noteID != noteID || !invitation.trigger.canPresentInNote { return nil }
        return invitation.id
    }

    func discardInvitation(forNote noteID: UUID) {
        if invitation?.noteID == noteID {
            invitation = nil
        }
    }

    func clearPendingInvitation(for userId: String) {
        if invitation?.userID.caseInsensitiveCompare(userId) == .orderedSame {
            invitation = nil
        }
    }

    func requestReviewAfterPause(invitationID: UUID, request: () -> Bool) async {
        try? await Task.sleep(for: .seconds(2))
        guard !Task.isCancelled, let userID = AuthService.shared.currentUserId else { return }
        requestReview(invitationID: invitationID, userID: userID, request: request)
    }

    func requestReview(invitationID: UUID, userID: String, now: Date = Date(), request: () -> Bool) {
        let recentAttempts = recentAttemptDates(at: now)
        guard let invitation, invitation.id == invitationID, invitation.userID == userID,
              canRequestReview(at: now, recentAttempts: recentAttempts),
              request() else { return }

        promptAttemptDates = recentAttempts + [now]
        lastPromptEventCount = successfulEventCount
        pendingTranscriptNoteIDs = []
        self.invitation = nil
        ProductAnalytics.shared.capture("rating_prompt_requested", properties: [
            "attempt_index": recentAttempts.count + 1,
            "trigger": invitation.trigger.rawValue
        ])
    }

    func openFeedbackEmail() {
        guard let url = URL(string: "mailto:skye@sponteoai.com?subject=ChillScript%20Feedback") else {
            return
        }

        UIApplication.shared.open(url)
    }

    func openAppStoreReview() {
        guard let url = URL(string: "https://apps.apple.com/app/id6758427839?action=write-review") else {
            return
        }

        UIApplication.shared.open(url)
    }
}

private extension AppRatingService {
    func countOutcomeOnce(_ key: String) -> Bool {
        var keys = Set(defaults.stringArray(forKey: countedOutcomeKeysKey) ?? [])
        guard keys.insert(key).inserted else { return false }
        defaults.set(Array(keys), forKey: countedOutcomeKeysKey)
        return true
    }

    func registerSuccessfulEvent(at now: Date) -> Int? {
        migrateLegacyPromptScheduleIfNeeded(now: now)
        successfulEventCount += 1
        let recentAttempts = recentAttemptDates(at: now)
        guard canRequestReview(at: now, recentAttempts: recentAttempts) else { return nil }
        return recentAttempts.count + 1
    }

    private func captureEligibility(trigger: Trigger, attemptIndex: Int) {
        ProductAnalytics.shared.capture("rating_prompt_eligible", properties: [
            "attempt_index": attemptIndex,
            "successful_event_count": successfulEventCount,
            "trigger": trigger.rawValue
        ])
    }

    func recentAttemptDates(at now: Date) -> [Date] {
        promptAttemptDates.filter { now.timeIntervalSince($0) < AppRatingPromptPolicy.attemptWindow }
    }

    func canRequestReview(at now: Date, recentAttempts: [Date]) -> Bool {
        AppRatingPromptPolicy.shouldRequest(
            successfulEventCount: successfulEventCount,
            attemptDates: recentAttempts,
            lastAttemptEventCount: lastPromptEventCount,
            now: now
        )
    }

    var pendingTranscriptNoteIDs: Set<String> {
        get { Set(defaults.stringArray(forKey: pendingTranscriptNoteIDsKey) ?? []) }
        set { defaults.set(Array(newValue), forKey: pendingTranscriptNoteIDsKey) }
    }

    var successfulEventCount: Int {
        get {
            migrateLegacyVoiceNoteCountIfNeeded()
            return defaults.integer(forKey: successfulEventCountKey)
        }
        set { defaults.set(newValue, forKey: successfulEventCountKey) }
    }

    var hasTriggeredPrompt: Bool {
        defaults.bool(forKey: hasTriggeredPromptKey)
    }

    var promptAttemptDates: [Date] {
        get {
            (defaults.array(forKey: promptAttemptDatesKey) as? [Double] ?? [])
                .map(Date.init(timeIntervalSince1970:))
        }
        set {
            defaults.set(newValue.map(\.timeIntervalSince1970), forKey: promptAttemptDatesKey)
        }
    }

    var lastPromptEventCount: Int {
        get { defaults.integer(forKey: lastPromptEventCountKey) }
        set { defaults.set(newValue, forKey: lastPromptEventCountKey) }
    }

    var countedLinkImportNoteIDs: Set<String> {
        get {
            let ids = defaults.stringArray(forKey: countedLinkImportNoteIDsKey) ?? []
            return Set(ids)
        }
        set {
            defaults.set(Array(newValue), forKey: countedLinkImportNoteIDsKey)
        }
    }

    func migrateLegacyVoiceNoteCountIfNeeded() {
        guard !defaults.bool(forKey: didMigrateLegacyVoiceNoteCountKey) else { return }

        let legacyCount = defaults.integer(forKey: legacySuccessfulVoiceNoteCountKey)
        if legacyCount > defaults.integer(forKey: successfulEventCountKey) {
            defaults.set(legacyCount, forKey: successfulEventCountKey)
        }
        defaults.set(true, forKey: didMigrateLegacyVoiceNoteCountKey)
    }

    func migrateLegacyPromptScheduleIfNeeded(now: Date) {
        guard !defaults.bool(forKey: didMigratePromptScheduleKey) else { return }

        if promptAttemptDates.isEmpty, hasTriggeredPrompt {
            // Older versions permanently stopped after one request. Treat that request as old
            // enough to retry, while still requiring fresh successful activity after updating.
            promptAttemptDates = [now.addingTimeInterval(-AppRatingPromptPolicy.repeatInterval)]
            lastPromptEventCount = successfulEventCount
        }
        defaults.set(true, forKey: didMigratePromptScheduleKey)
    }
}

enum AppRatingPromptPolicy {
    static let repeatInterval: TimeInterval = 30 * 24 * 60 * 60
    static let attemptWindow: TimeInterval = 365 * 24 * 60 * 60
    static let additionalEventsForRetry = 3
    static let maximumAttemptsPerWindow = 3

    static func shouldRequest(
        successfulEventCount: Int,
        attemptDates: [Date],
        lastAttemptEventCount: Int,
        now: Date
    ) -> Bool {
        if attemptDates.isEmpty {
            return successfulEventCount >= 1
        }
        guard attemptDates.count < maximumAttemptsPerWindow,
              let lastAttemptDate = attemptDates.max(),
              now.timeIntervalSince(lastAttemptDate) >= repeatInterval else { return false }

        return successfulEventCount - lastAttemptEventCount >= additionalEventsForRetry
    }
}
