import XCTest
@testable import chillnote

final class IntroPaywallDecisionTests: XCTestCase {
    func testConfirmedFreeShowsIntro() {
        XCTAssertEqual(IntroPaywallDecision.wait.resolve(confirmedFree: true, tier: .free), .present)
    }

    func testTimeoutOrFailureSkipsIntroEvenIfFreeResultArrivesLater() {
        let decision = IntroPaywallDecision.wait.resolve(confirmedFree: false, tier: .free)
        XCTAssertEqual(decision, .home)
        XCTAssertEqual(decision.resolve(confirmedFree: true, tier: .free), .home)
    }

    func testProOverridesEarlierFreeResult() {
        XCTAssertEqual(IntroPaywallDecision.wait.resolve(confirmedFree: true, tier: .pro), .home)
    }

    func testLateProClosesIntro() {
        XCTAssertEqual(IntroPaywallDecision.present.resolve(confirmedFree: false, tier: .pro), .home)
    }
}
