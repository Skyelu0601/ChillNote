import XCTest
@testable import chillnote

final class TeleprompterScriptTests: XCTestCase {
    func testRecordingStartsAtTranscriptBody() {
        XCTAssertEqual(TeleprompterScript.fromNote("## Transcript\n\nSay **hello**."), "Say **hello**.")
        XCTAssertEqual(TeleprompterScript.fromNote("## Transcript"), "")
    }

    func testLocalizedHeadingIsRemovedAndLaterHeadingsArePreserved() {
        let body = "第一段\n\n## Transcript\n第二段"
        XCTAssertEqual(TeleprompterScript.fromNote("\r\n# 转写文字\u{2029}\u{2029}" + body), body)
    }

    func testOtherHeadingAndPlainTextArePreserved() {
        for content in ["## Opening\nSay hello.", "Transcript\nSay hello."] {
            XCTAssertEqual(TeleprompterScript.fromNote(content), content)
        }
    }
}
