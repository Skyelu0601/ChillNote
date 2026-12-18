import SwiftData
import SwiftUI

extension HomeView {
    var homeRatingInvitationID: UUID? {
        guard scenePhase == .active, navigationPath.isEmpty,
              !speechRecognizer.isRecording, !speechRecognizer.isStartingRecording,
              !showingSettings, !showSubscription,
              !showDeleteConfirmation, !showEmptyTrashConfirmation, taggingNote == nil,
              !showTranscriptionFailureAlert, !showClipboardLinkImportErrorAlert,
              !showImportNotificationPermissionPrompt,
              !isSearchVisible, !isSelectionMode, !isTrashSelected,
              firstActionGuide.stage != .sharePrompt, firstActionGuide.stage != .openImportedNote else { return nil }

        return ratingService.invitationID(for: currentUserId)
    }

    func registerCompletedLinkImportsForRating() {
        guard let userId = currentUserId else { return }

        let descriptor = FetchDescriptor<Note>(
            predicate: #Predicate<Note> { note in
                note.userId == userId
                && note.deletedAt == nil
                && note.sourceURL != nil
            }
        )

        guard let notes = try? modelContext.fetch(descriptor) else { return }

        for note in notes where note.importStatus == .completed || note.importStatus == .failed {
            ProductAnalytics.shared.captureLinkImportResult(note)
            if note.hasCompletedLinkTranscript {
                AppRatingService.shared.registerSuccessfulLinkImportCompletion(noteID: note.id)
            }
        }
    }
}
