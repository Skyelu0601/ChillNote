import Foundation

enum TeleprompterScript {
    // Imported headings are saved in the note's original language.
    private static let transcriptHeadings: Set<String> = [
        "Transcript", "Transkript", "Transcripción", "Transcription", "文字起こし", "녹취록",
        "Transcrição", "转写文字", "轉寫文字"
    ]

    static func fromNote(_ content: String) -> String {
        let script = content.drop(while: \.isWhitespace)
        let firstLine = script.prefix { !$0.isNewline }
        let heading = firstLine.drop(while: { $0 == "#" })
        let markerCount = firstLine.count - heading.count
        guard (1...6).contains(markerCount),
              heading.first?.isWhitespace == true,
              transcriptHeadings.contains(heading.trimmingCharacters(in: .whitespaces)) else {
            return content
        }
        return String(script.dropFirst(firstLine.count).drop(while: \.isWhitespace))
    }
}
