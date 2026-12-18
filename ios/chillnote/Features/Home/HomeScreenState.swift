import SwiftUI
import SwiftData

/// Only the blank-note creation action uses this route. Reopened notes,
/// imports and voice notes must never inherit automatic draft cleanup.
struct NewBlankNoteRoute: Hashable {
    let note: Note
}

struct TranslateLanguage: Identifiable {
    let id: String
    let name: String
    let displayName: String
    let flag: String

    static let defaultLanguages: [TranslateLanguage] = [
        TranslateLanguage(id: "zh-Hans", name: "Simplified Chinese", displayName: "简体中文", flag: "🇨🇳"),
        TranslateLanguage(id: "zh-Hant", name: "Traditional Chinese", displayName: "繁體中文", flag: "🇭🇰"),
        TranslateLanguage(id: "fr", name: "French", displayName: "Français", flag: "🇫🇷"),
        TranslateLanguage(id: "en", name: "English", displayName: "English", flag: "🇺🇸"),
        TranslateLanguage(id: "de", name: "German", displayName: "Deutsch", flag: "🇩🇪"),
        TranslateLanguage(id: "ja", name: "Japanese", displayName: "日本語", flag: "🇯🇵"),
        TranslateLanguage(id: "es", name: "Spanish", displayName: "Español", flag: "🇪🇸"),
        TranslateLanguage(id: "pt-BR", name: "Portuguese", displayName: "Português", flag: "🇧🇷"),
        TranslateLanguage(id: "ko", name: "Korean", displayName: "한국어", flag: "🇰🇷")
    ]
}

struct HomeScreenState {
    let selectedTab: HomePrimaryTab
    let showQuickCaptureSheet: Bool
    let navigationPath: NavigationPath
    let isSelectionMode: Bool
    let isSearchVisible: Bool
    let isTrashSelected: Bool
    let showingSettings: Bool
    let showDeleteConfirmation: Bool
    let showEmptyTrashConfirmation: Bool
    let taggingNote: Note?
    let selectedTag: Tag?
    let selectedSection: NoteSection?
    let selectedNotes: Set<UUID>
    let isVoiceMode: Bool
    let isProMember: Bool
    let creditBalance: Int

    let cachedVisibleNotes: [Note]
    let isLoadingNotes: Bool
    let isInitialNotesSync: Bool
    let hasLoadedNotesAtLeastOnce: Bool
    let notesLoadErrorMessage: String?
    let availableTags: [Tag]
    let speechRecognizer: SpeechRecognizer
    let syncManager: SyncManager
    let headerTitle: String
    let accountInitials: String?

    let pendingRecordings: [PendingRecording]
}

enum HomeScreenAction {
    case selectTab(HomePrimaryTab)
    case setShowQuickCaptureSheet(Bool)
    case startQuickVoiceCapture
    case openSearchMatch(Note, String)
    case setNavigationPath(NavigationPath)
    case setVoiceMode(Bool)
    case setShowingSettings(Bool)
    case refreshPendingRecordings
    case setShowDeleteConfirmation(Bool)
    case setShowEmptyTrashConfirmation(Bool)
    case setTaggingNote(Note?)
    case setSelectedTag(Tag?)
    case setSelectedSection(NoteSection?)
    case setTrashSelected(Bool)
    case selectSection(NoteSection)

    case enterSelectionMode
    case toggleSearch
    case exitSelectionMode
    case selectAll
    case deselectAll

    case restoreNote(Note)
    case deleteNotePermanently(Note)
    case togglePin(Note)
    case moveNote(Note, NoteSection)
    case deleteNote(Note)
    case loadMoreIfNeeded(Note)
    case retryLoadNotes
    case toggleNoteSelection(Note)

    case cancelVoice
    case confirmVoice
    case pasteLink(URL)
    case createBlankNote

    case deleteSelectedNotes
    case emptyTrash
    case addTag(Note, String, String)
    case hideKeyboard

    case showSettings
    case openSubscription
    case resolveLinkImportCredits(Note)

    case noteDetailDisappear(Note)
}
