import XCTest
import UIKit

final class AdaptiveLayoutUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testOnboardingCannotSwipePastUnfinishedDemo() {
        let app = onboardingApp(page: 1)
        app.launch()
        let demo = app.descendants(matching: .any)["onboarding.page.save_video"].firstMatch
        XCTAssertTrue(demo.waitForExistence(timeout: 15))
        app.swipeLeft()
        XCTAssertTrue(demo.isHittable)
        app.swipeLeft()
        XCTAssertTrue(demo.isHittable)
    }

    @MainActor
    func testHooksDemoShrinksBeforeShowingTransition() {
        let app = onboardingApp(page: 4)
        app.launchArguments += ["-onboarding-demo-manual-start"]
        app.launch()
        let demo = app.buttons["onboarding.page.generate_hooks"]
        XCTAssertTrue(demo.waitForExistence(timeout: 15))
        let initialWidth = demo.frame.width
        let message = app.staticTexts["Beyond hooks, you can create more with 10+ creator skills."]
        XCTAssertFalse(message.exists)
        let largeDemo = XCTAttachment(screenshot: app.screenshot())
        largeDemo.name = "Demo3 - large playback"
        largeDemo.lifetime = .keepAlways
        add(largeDemo)
        demo.tap()

        XCTAssertTrue(message.waitForExistence(timeout: 12))
        XCTAssertLessThan(demo.frame.width, initialWidth - 20)
        XCTAssertTrue(app.buttons["Explore Creator Skills"].waitForExistence(timeout: 5))
        XCTAssertTrue(message.isHittable)
        let compactDemo = XCTAttachment(screenshot: app.screenshot())
        compactDemo.name = "Demo3 - compact with Beyond hooks"
        compactDemo.lifetime = .keepAlways
        add(compactDemo)
    }

    @MainActor
    func testOnboardingSkillsCanScrollInLandscape() {
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let app = onboardingApp(page: 5)
        app.launch()
        let page = app.descendants(matching: .any)["onboarding.page.ai_skills"].firstMatch
        XCTAssertTrue(page.waitForExistence(timeout: 15))
        let lastRow = app.staticTexts["Build Your Own"]
        let originalY = lastRow.exists ? lastRow.frame.minY : nil
        app.scrollViews.firstMatch.swipeUp()
        for _ in 0..<6 {
            if lastRow.exists && lastRow.isHittable { break }
            app.scrollViews.firstMatch.swipeUp()
        }
        XCTAssertTrue(lastRow.exists)
        XCTAssertTrue(lastRow.isHittable)
        if let originalY {
            XCTAssertLessThan(lastRow.frame.minY, originalY)
        }
    }

    @MainActor
    func testNoteDraftSurvivesWindowRotation() {
        XCUIDevice.shared.orientation = .portrait
        defer { XCUIDevice.shared.orientation = .portrait }
        let app = XCUIApplication()
        app.launchArguments = ["-note-detail-design-preview", "-AppleLanguages", "(en)"]
        app.launch()
        let editor = app.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 15))
        editor.tap()
        editor.typeText("Resize draft stays here")
        for orientation in [UIDeviceOrientation.landscapeLeft, .portrait] {
            XCUIDevice.shared.orientation = orientation
            XCTAssertTrue(editor.isHittable)
            XCTAssertTrue((editor.value as? String)?.contains("Resize draft stays here") == true)
        }
    }

    @MainActor
    private func onboardingApp(page: Int) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-OnboardingScreenshotMode", "-AppleLanguages", "(en)"]
        app.launchEnvironment["CHILLSCRIPT_SCREENSHOT_PAGE"] = String(page)
        return app
    }
}
