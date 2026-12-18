import CryptoKit
import Foundation

/// Cleanup helper for legacy local note-conversation archives created by older app versions.
struct NoteConversationArchive {
    let url: URL

    init(userID: String, noteID: UUID, directory: URL? = nil) {
        let root = directory ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("NoteConversations", isDirectory: true)
        url = root
            .appendingPathComponent(Self.fingerprint(userID.lowercased()), isDirectory: true)
            .appendingPathComponent(noteID.uuidString.lowercased() + ".json")
    }

    func remove() throws {
        if FileManager.default.fileExists(atPath: url.path) {
            try FileManager.default.removeItem(at: url)
        }
    }

    static func removeAccount(_ userID: String, directory: URL? = nil) throws {
        let archive = NoteConversationArchive(userID: userID, noteID: UUID(), directory: directory)
        let folder = archive.url.deletingLastPathComponent()
        if FileManager.default.fileExists(atPath: folder.path) {
            try FileManager.default.removeItem(at: folder)
        }
    }

    private static func fingerprint(_ value: String) -> String {
        SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
