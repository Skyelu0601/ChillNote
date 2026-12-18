import XCTest
@testable import chillnote

final class ReviewLoginTests: XCTestCase {
    func testOnlyAppReviewUsesPassword() {
        XCTAssertTrue(AppConfig.usesReviewPassword(" AppReview@chillnoteai.com "))
        for email in ["", "user@example.org", "appreview+tag@chillnoteai.com",
                      "appreview@chillnoteai.com.example.org", "androidreview@chillnoteai.com"] {
            XCTAssertFalse(AppConfig.usesReviewPassword(email))
        }
    }
}
