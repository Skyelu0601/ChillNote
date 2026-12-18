import SwiftUI
import SwiftData

enum NoteContentFormat: String {
    case text
    case checklist
}

enum NoteImportStatus: String {
    case none
    case queued
    case processing
    case completed
    case failed
}

struct NoteSourceMetadata: Equatable, Sendable {
    let url: String
    let title: String
    let platformID: String
    let platformName: String
    let host: String
    let authorName: String?
    let authorHandle: String?

    init(
        url: String,
        title: String,
        platformID: String,
        platformName: String,
        host: String,
        authorName: String? = nil,
        authorHandle: String? = nil
    ) {
        self.url = url
        self.title = title
        self.platformID = platformID
        self.platformName = platformName
        self.host = host
        self.authorName = authorName
        self.authorHandle = authorHandle
    }

    var authorDisplayName: String? {
        let name = authorName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !name.isEmpty {
            return name
        }

        let handle = authorHandle?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "@"))
            ?? ""
        return handle.isEmpty ? nil : "@\(handle)"
    }
}

@Model
final class Note {
    var id: UUID
    var userId: String
    var content: String  // Markdown format - persisted source of truth
    var contentFormat: String
    var checklistNotes: String
    var previewPlainText: String
    var createdAt: Date
    var updatedAt: Date
    var deletedAt: Date?
    var pinnedAt: Date?
    var version: Int
    /// Durable sync identity reported by the server for the version that the
    /// client currently uses as its upload baseline.
    var serverMutationId: String?
    /// Durable identity and content snapshot of the most recent local upload.
    /// Keeping these across process restarts makes a retried request idempotent.
    var lastSubmittedMutationId: String?
    var lastSubmittedFingerprint: String?
    /// Fingerprint of the last local state that received an authoritative ACK.
    var acknowledgedFingerprint: String?
    var serverUpdatedAt: Date
    var serverDeletedAt: Date?
    var lastModifiedByDeviceId: String?
    var contentParseBackup: String?
    var sourceURL: String?
    var sourceTitle: String?
    var sourcePlatformID: String?
    var sourcePlatformName: String?
    var sourceHost: String?
    var sourceAuthorName: String?
    var sourceAuthorHandle: String?
    var sourceCapturedAt: Date?
    var sectionRaw: String?
    var importStatusRaw: String?
    var importJobId: String?
    var importErrorCode: String?
    var importStartedAt: Date?
    var importCompletedAt: Date?
    
    @Relationship
    var tags: [Tag] = []
    
    /// Get display text for previews (strips Markdown formatting)
    var displayText: String {
        return makePreviewPlainText()
    }
    
    /// Strip basic Markdown formatting for plain text display
    private func stripMarkdownFormatting(_ text: String) -> String {
        var result = text
        // Remove headers
        result = result.replacingOccurrences(
            of: #"(?m)^#{1,6}\s+"#,
            with: "",
            options: .regularExpression
        )
        // Remove bold
        result = result.replacingOccurrences(of: "**", with: "")
        // Remove italic
        result = result.replacingOccurrences(of: "*", with: "")
        // Remove code
        result = result.replacingOccurrences(of: "`", with: "")
        // Remove local image markdown from card/search previews.
        result = result.replacingOccurrences(of: #"!\[[^\]]*\]\([^)]+\)"#, with: "", options: .regularExpression)
        // Keep checklist intent in home preview using visual checkboxes
        result = result.replacingOccurrences(of: "- [ ] ", with: "\(RichTextConverter.Config.checkboxUncheckedSymbol) ")
        result = result.replacingOccurrences(of: "- [x] ", with: "\(RichTextConverter.Config.checkboxCheckedSymbol) ")
        result = result.replacingOccurrences(of: "- [X] ", with: "\(RichTextConverter.Config.checkboxCheckedSymbol) ")
        // Remove bullet markers
        result = result.replacingOccurrences(
            of: #"(?m)^[\-\•]\s+"#,
            with: "",
            options: .regularExpression
        )
        return result
    }

    @Relationship(deleteRule: .cascade, inverse: \ChecklistItem.note)
    var checklistItems: [ChecklistItem] = []

    init(content: String, userId: String) {
        let now = Date()
        self.id = UUID()
        self.userId = userId
        self.content = content
        self.contentFormat = NoteContentFormat.text.rawValue
        self.checklistNotes = ""
        self.previewPlainText = ""
        self.createdAt = now
        self.updatedAt = now
        self.deletedAt = nil
        self.pinnedAt = nil
        // No server row exists yet; protocol-v4 compares this baseline to the
        // server's implicit version zero on first upload.
        self.version = 0
        self.serverMutationId = nil
        self.lastSubmittedMutationId = nil
        self.lastSubmittedFingerprint = nil
        self.acknowledgedFingerprint = nil
        self.serverUpdatedAt = now
        self.serverDeletedAt = nil
        self.lastModifiedByDeviceId = nil
        self.contentParseBackup = nil
        self.sourceURL = nil
        self.sourceTitle = nil
        self.sourcePlatformID = nil
        self.sourcePlatformName = nil
        self.sourceHost = nil
        self.sourceAuthorName = nil
        self.sourceAuthorHandle = nil
        self.sourceCapturedAt = nil
        self.sectionRaw = NoteSection.inbox.rawValue
        self.importStatusRaw = nil
        self.importJobId = nil
        self.importErrorCode = nil
        self.importStartedAt = nil
        self.importCompletedAt = nil
        self.tags = []

        if let parsed = ChecklistMarkdown.parse(content) {
            self.contentFormat = NoteContentFormat.checklist.rawValue
            self.checklistNotes = parsed.notes
            self.checklistItems = parsed.items.enumerated().map { index, item in
                ChecklistItem(text: item.text, isDone: item.isDone, sortOrder: index, note: self)
            }
            self.content = ChecklistMarkdown.serialize(notes: self.checklistNotes, items: self.checklistItems)
        }

        self.refreshPreviewPlainText()
    }

    var isChecklist: Bool {
        contentFormat == NoteContentFormat.checklist.rawValue
    }

    var isEmptyNote: Bool {
        content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var section: NoteSection {
        get {
            guard let sectionRaw else { return .inbox }
            return NoteSection(rawValue: sectionRaw) ?? .inbox
        }
        set {
            sectionRaw = newValue.rawValue
        }
    }

    var importStatus: NoteImportStatus {
        get {
            guard let importStatusRaw else { return .none }
            return NoteImportStatus(rawValue: importStatusRaw) ?? .none
        }
        set {
            importStatusRaw = newValue == .none ? nil : newValue.rawValue
        }
    }

    var isLinkImportInProgress: Bool {
        importStatus == .queued || importStatus == .processing
    }

    var hasCompletedLinkTranscript: Bool {
        sourceURL != nil
            && importStatus == .completed
            && importJobId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
            && !isEmptyNote
    }

    var sourceMetadata: NoteSourceMetadata? {
        guard let sourceURL,
              let url = URL(string: sourceURL),
              ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
            return nil
        }

        let host = sourceHost?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? url.host(percentEncoded: false)
            ?? ""
        let platformID = sourcePlatformID?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? NoteSourcePlatformResolver.platform(for: url).id
        let platformName = sourcePlatformName?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? NoteSourcePlatformResolver.platform(for: url).displayName
        let title = sourceTitle?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? host

        let authorName = nonEmptySourceValue(sourceAuthorName) ?? legacySourceAuthorName
        let authorHandle = nonEmptySourceValue(sourceAuthorHandle)

        return NoteSourceMetadata(
            url: sourceURL,
            title: title.isEmpty ? sourceURL : title,
            platformID: platformID,
            platformName: platformName,
            host: host,
            authorName: authorName,
            authorHandle: authorHandle
        )
    }

    private func nonEmptySourceValue(_ value: String?) -> String? {
        let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    private var legacySourceAuthorName: String? {
        let authorHeadings: Set<String> = ["Author", "Autor", "Auteur", "作者", "작성자"]
        let unknownAuthors: Set<String> = [
            "Unknown author",
            "Unbekannter Autor",
            "Autor desconocido",
            "Autor desconhecido",
            "Auteur inconnu",
            "不明な作者",
            "알 수 없는 작성자",
            "未知作者"
        ]
        let lines = content
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
            .components(separatedBy: "\n")

        guard let headingIndex = lines.firstIndex(where: { line in
            let heading = line.trimmingCharacters(in: .whitespacesAndNewlines)
            guard heading.hasPrefix("## ") else { return false }
            return authorHeadings.contains(String(heading.dropFirst(3)))
        }) else {
            return nil
        }

        for line in lines.dropFirst(headingIndex + 1) {
            let candidate = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if candidate.hasPrefix("#") {
                break
            }
            if !candidate.isEmpty {
                return unknownAuthors.contains(candidate) ? nil : candidate
            }
        }
        return nil
    }

    func applySourceMetadata(_ source: NoteSourceMetadata?) {
        sourceURL = source?.url
        sourceTitle = source?.title
        sourcePlatformID = source?.platformID
        sourcePlatformName = source?.platformName
        sourceHost = source?.host
        sourceAuthorName = source?.authorName
        sourceAuthorHandle = source?.authorHandle
        sourceCapturedAt = source == nil ? nil : Date()
    }

    func syncContentStructure(with context: ModelContext) {
        guard let parsed = ChecklistMarkdown.parse(content) else {
            contentParseBackup = content
            if isChecklist {
                contentFormat = NoteContentFormat.text.rawValue
            }
            refreshPreviewPlainText()
            return
        }

        contentParseBackup = nil

        contentFormat = NoteContentFormat.checklist.rawValue
        checklistNotes = parsed.notes

        // Update existing checklist items in place to preserve any future local metadata.
        var updatedItems: [ChecklistItem] = []
        for (index, item) in parsed.items.enumerated() {
            if index < checklistItems.count {
                let existingItem = checklistItems[index]
                existingItem.text = item.text
                existingItem.isDone = item.isDone
                existingItem.sortOrder = index
                updatedItems.append(existingItem)
            } else {
                let newItem = ChecklistItem(text: item.text, isDone: item.isDone, sortOrder: index, note: self)
                context.insert(newItem)
                updatedItems.append(newItem)
            }
        }

        if checklistItems.count > parsed.items.count {
            let itemsToRemove = checklistItems.suffix(from: parsed.items.count)
            for item in itemsToRemove {
                context.delete(item)
            }
        }

        checklistItems = updatedItems
        refreshPreviewPlainText()
    }

    func updateContent(_ newContent: String) {
        guard content != newContent else { return }
        content = newContent
        refreshPreviewPlainText()
    }
    
    func markDeleted() {
        deletedAt = Date()
        updatedAt = deletedAt ?? updatedAt
    }

    func refreshPreviewPlainText() {
        previewPlainText = makePreviewPlainText()
    }

    private func makePreviewPlainText() -> String {
        let sourceText = stripMarkdownFormatting(content)
        let limit = 360
        if sourceText.count <= limit {
            return sourceText
        }
        let prefixText = sourceText.prefix(limit)
        return "\(prefixText)..."
    }
    
}

extension Note: Hashable {
    static func == (lhs: Note, rhs: Note) -> Bool {
        lhs.id == rhs.id
    }
    
    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}
