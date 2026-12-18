#if DEBUG
import SwiftUI
import SwiftData

/// Local screenshot fixtures use the shipped views with an isolated, in-memory library.
@MainActor
struct StoreScreenshotPreview: View {
    @StateObject private var fixture = StoreScreenshotFixture()
    private let screen = ProcessInfo.processInfo.environment["CHILLSCRIPT_STORE_SCREEN"] ?? "home"

    var body: some View {
        destination
            .modelContainer(fixture.container)
            .environmentObject(AuthService.shared)
            .environmentObject(fixture.syncManager)
            .preferredColorScheme(.light)
    }

    @ViewBuilder
    private var destination: some View {
        switch screen {
        case "transcript":
            NavigationStack {
                NoteDetailView(
                    note: fixture.transcript,
                    firstActionGuide: fixture.guide
                )
            }
        case "record":
            NavigationStack {
                NoteDetailView(
                    note: fixture.script,
                    firstActionGuide: fixture.guide,
                    initialWorkspace: .record
                )
            }
        case "skills":
            StoreScreenshotSkillsPreview(notes: fixture.notes)
        case "chillo":
            ChilloStoreScreenshotPreview()
        default:
            StoreScreenshotHomeView(notes: fixture.notes)
        }
    }
}

@MainActor
private struct StoreScreenshotSkillsPreview: View {
    let notes: [Note]
    @State private var isPresented = false
    private let installedHeading = "INSTALLED"
    private let availableHeading = "AVAILABLE"

    var body: some View {
        StoreScreenshotHomeView(notes: notes)
            .sheet(isPresented: $isPresented) {
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(verbatim: installedHeading)
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(.textSub)
                                .padding(.horizontal, 4)

                            VStack(spacing: 0) {
                                ForEach(Array(StoreScreenshotSkill.originals.enumerated()), id: \.element.id) { index, item in
                                    StoreScreenshotSkillRow(item: item)
                                    if index < StoreScreenshotSkill.originals.count - 1 {
                                        Divider()
                                            .padding(.leading, 68)
                                    }
                                }
                            }
                            .background(Color.white)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .stroke(Color.borderSubtle, lineWidth: 1)
                            }

                            Text(verbatim: availableHeading)
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(.textSub)
                                .padding(.horizontal, 4)
                                .padding(.top, 20)
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 18)
                        .padding(.bottom, 28)
                    }
                    .background(Color.bgPrimary.ignoresSafeArea())
                    .navigationTitle(L10n.text("note_detail.ai_skills.sheet.title"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(L10n.text("common.close")) { isPresented = false }
                        }
                        ToolbarItem(placement: .topBarTrailing) {
                            Button(L10n.text("settings.account.manage")) { }
                        }
                    }
                }
                .presentationDetents([.large])
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(24)
            }
            .task { isPresented = true }
    }
}

private struct StoreScreenshotSkill: Identifiable {
    let id: String
    let name: String
    let summary: String

    var recipe: AgentRecipe {
        AgentRecipe.allRecipes.first { $0.id == id }!
    }

    var hasSettings: Bool { id == "caption_pack" || id == "repurpose_pack" }

    // Original screenshot sample copy is kept verbatim for this English-only artwork.
    static let originals: [StoreScreenshotSkill] = [
        .init(id: "rewrite", name: "Rewrite", summary: "Rewrite notes."),
        .init(id: "hook_generator", name: "Hook", summary: "Generate a mixed set of hooks for one idea."),
        .init(id: "caption_pack", name: "Caption", summary: "Create ready-to-post captions for TikTok, Reels, and YouTube videos."),
        .init(id: "repurpose_pack", name: "Repurpose", summary: "Turn one piece of content into native posts for multiple platforms."),
        .init(id: "why_viral", name: "Why Viral", summary: "Analyze why an idea might spread."),
        .init(id: "summarize", name: "Summarize", summary: "Condense long text into a short summary."),
        .init(id: "translate", name: "Translate", summary: "Translate notes into another language."),
        .init(id: "humanizer", name: "Humanizer", summary: "Make text sound more natural and less AI-written.")
    ]
}

private struct StoreScreenshotSkillRow: View {
    let item: StoreScreenshotSkill

    var body: some View {
        HStack(spacing: 12) {
            CreatorSkillIcon(recipe: item.recipe, size: 18, container: 40)
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: item.name)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(.textMain)
                Text(verbatim: item.summary)
                    .font(.system(size: 13))
                    .foregroundColor(.textSub)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if item.hasSettings {
                Image(systemName: "slider.horizontal.3")
                    .font(.system(size: 17, weight: .medium))
                    .foregroundColor(.textSub)
                    .frame(width: 36, height: 44)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
    }
}

@MainActor
private struct StoreScreenshotHomeView: View {
    let notes: [Note]
    @State private var selectedSection: NoteSection = .inbox
    @State private var isVoiceMode = false
    @StateObject private var speechRecognizer = SpeechRecognizer()

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                VStack(spacing: 0) {
                    HomeHeaderView(
                        isSelectionMode: false,
                        isTrashSelected: false,
                        isSearchVisible: false,
                        isRecording: false,
                        headerTitle: "ChillScript",
                        selectedNotesCount: 0,
                        visibleNotesCount: notes.count,
                        onToggleSearch: {},
                        onExitSelectionMode: {},
                        onSelectAll: {},
                        onDeselectAll: {},
                        onShowDeleteConfirmation: {},
                        onShowEmptyTrashConfirmation: {}
                    )

                    HomeSectionPicker(selectedSection: selectedSection, onSelect: { selectedSection = $0 })
                        .padding(.horizontal, BrandTokens.Space.s4)
                        .padding(.top, BrandTokens.Space.s3)

                    ScrollView {
                        HomeNotesListView(
                            cachedVisibleNotes: notes,
                            searchQuery: "",
                            isLoading: false,
                            isInitialSyncing: false,
                            hasLoadedAtLeastOnce: true,
                            loadErrorMessage: nil,
                            isTrashSelected: false,
                            selectedSection: selectedSection,
                            isSelectionMode: false,
                            selectedNotes: [],
                            showDefaultEmptyStateMessage: true,
                            onReachBottom: { _ in },
                            onRetryLoad: {},
                            onToggleNoteSelection: { _ in },
                            onEnterSelectionMode: {},
                            onRestoreNote: { _ in },
                            onDeleteNotePermanently: { _ in },
                            onTogglePin: { _ in },
                            onManageTags: { _ in },
                            onMoveNote: { _, _ in },
                            onDeleteNote: { _ in },
                            isProMember: true,
                            onResolveCredits: { _ in }
                        )
                        .padding(.top, 16)
                    }
                }

                ChatInputBar(
                    isVoiceMode: $isVoiceMode,
                    speechRecognizer: speechRecognizer,
                    onCancelVoice: {},
                    onConfirmVoice: {},
                    onPasteLink: { _ in },
                    onCreateBlankNote: {},
                    enforceVoiceQuota: false
                )
            }
            .background(Color.bgPrimary.ignoresSafeArea())
            .navigationBarHidden(true)
        }
    }
}

@MainActor
private final class StoreScreenshotFixture: ObservableObject {
    let container: ModelContainer
    let notes: [Note]
    let transcript: Note
    let script: Note
    let syncManager = SyncManager()
    let guide: FirstActionGuideService

    init() {
        container = try! ModelContainer(
            for: Note.self, Tag.self, ChecklistItem.self,
            configurations: ModelConfiguration(isStoredInMemoryOnly: true)
        )
        let previewUser = "store-screenshot-fixture"
        let calendar = Calendar.current
        let now = Date()
        let yesterday = calendar.date(bySettingHour: 9, minute: 39, second: 0,
                                      of: calendar.date(byAdding: .day, value: -1, to: now)!)!
        let monday = calendar.nextDate(after: now,
                                       matching: DateComponents(hour: 12, minute: 2, weekday: 2),
                                       matchingPolicy: .nextTime, direction: .backward)!
        let sunday = calendar.nextDate(after: now,
                                       matching: DateComponents(hour: 10, minute: 59, weekday: 1),
                                       matchingPolicy: .nextTime, direction: .backward)!

        // These are sample saved-video contents, not new product interface copy.
        let savedAI = Note(content: """
        # Transcript
        5 ChatGPT plugins you need to install so you'll go from thinking AI is not that good to AI doing all your work for you.
        Number one is Product Design. It'll take...
        """, userId: previewUser)
        savedAI.applySourceMetadata(NoteSourceMetadata(
            url: "https://www.instagram.com/",
            title: "Drop “LIST” below and I’ll s...",
            platformID: "instagram", platformName: "Instagram", host: "instagram.com",
            authorName: "Justyn Berkovits | AI for Solo Fou..."
        ))
        savedAI.createdAt = yesterday
        savedAI.updatedAt = yesterday

        let savedWorkflow = Note(content: """
        # Transcript
        This app can turn any TikTok into a Reels or YouTube video you save into a content idea. Here's how it works.
        First, find a video you like and share it dir...
        """, userId: previewUser)
        savedWorkflow.applySourceMetadata(NoteSourceMetadata(
            url: "https://www.youtube.com/",
            title: "Turn Any Saved Video Into a...",
            platformID: "youtube", platformName: "YouTube", host: "youtube.com",
            authorName: "SkyeLu - AI Builder"
        ))
        savedWorkflow.createdAt = monday
        savedWorkflow.updatedAt = savedWorkflow.createdAt

        let savedUpdates = Note(content: """
        # Transcript
        Some social media updates that are going to trap you because they are groundbreaking.
        """, userId: previewUser)
        savedUpdates.applySourceMetadata(NoteSourceMetadata(
            url: "https://www.tiktok.com/",
            title: "Huge social media updates…",
            platformID: "tiktok", platformName: "TikTok", host: "tiktok.com",
            authorName: "Vicky Owens"
        ))
        savedUpdates.createdAt = sunday
        savedUpdates.updatedAt = savedUpdates.createdAt

        let scriptContent = """
        The creators on this app that will make it long term are always the ones that understand and accept Murphy's Law.

        Your camera dies mid-film. Your microphone dies mid-film. You're editing for an hour and then your phone deletes the video.

        The video you spent literally hours filming and editing ended up getting 230 views. But then you post a video that you weren't even going to post and it takes off.

        If you expect everything to go perfectly, it never will.

        It's not that these creators on your For You page are having fewer bad days; it's just that they have learned to control how they react to them.
        """
        transcript = Note(content: "# Transcript\n\n" + scriptContent, userId: previewUser)
        script = Note(content: scriptContent, userId: previewUser)
        let source = NoteSourceMetadata(
            url: "https://www.tiktok.com/",
            title: "Never expect perfection. It never happens #contentcreator",
            platformID: "tiktok", platformName: "TikTok", host: "tiktok.com",
            authorName: "NICK FOWLER"
        )
        transcript.applySourceMetadata(source)
        script.applySourceMetadata(source)
        notes = [savedAI, savedWorkflow, savedUpdates]
        for note in notes + [transcript, script] {
            container.mainContext.insert(note)
        }
        let defaults = UserDefaults(suiteName: "store-screenshot-guide-" + UUID().uuidString)!
        guide = FirstActionGuideService(defaults: defaults)
    }
}
#endif
