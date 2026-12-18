import XCTest
import CoreGraphics
import SwiftUI
import UIKit
@testable import chillnote

final class TeleprompterPanelLayoutTests: XCTestCase {
    func testPanelRemainsInsideContainerAtEveryDragExtreme() {
        let sizes = [
            CGSize(width: 320, height: 180),
            CGSize(width: 390, height: 540),
            CGSize(width: 740, height: 610),
            CGSize(width: 290, height: 120)
        ]
        for size in sizes {
            for scale: CGFloat in [0.78, 1, 1.35] {
                let layout = TeleprompterPanelLayout(containerSize: size, requestedScale: scale, requestedFontSize: 36)
                for offset in [CGSize(width: -2_000, height: -2_000), CGSize.zero,
                               CGSize(width: 2_000, height: 2_000)] {
                    assertFits(layout, offset: offset, container: size)
                }
            }
        }
    }

    func testClosingFromWideWindowReclampsPreviouslyDraggedPanel() {
        let wide = TeleprompterPanelLayout(
            containerSize: CGSize(width: 740, height: 610), requestedScale: 1.35, requestedFontSize: 24
        )
        let previousOffset = wide.clampedOffset(CGSize(width: 800, height: 800))
        let narrowSize = CGSize(width: 290, height: 120)
        let narrow = TeleprompterPanelLayout(containerSize: narrowSize, requestedScale: wide.scale, requestedFontSize: 24)

        XCTAssertLessThan(narrow.scale, wide.scale)
        assertFits(narrow, offset: previousOffset, container: narrowSize)
        XCTAssertEqual(narrow.clampedOffset(narrow.clampedOffset(previousOffset)), narrow.clampedOffset(previousOffset))
    }

    func testEmptyTransientLayoutProducesFiniteNonnegativeDimensions() {
        let layout = TeleprompterPanelLayout(containerSize: .zero, requestedScale: 1.35, requestedFontSize: 24)
        XCTAssertEqual(layout.panelSize, .zero)
        XCTAssertEqual(layout.center(for: CGSize(width: 1_000, height: 1_000)), .zero)
        XCTAssertTrue(layout.scale.isFinite)
    }

    @MainActor
    func testTextAreaFitsFourLinesAtEveryFontSize() {
        for fontSize: CGFloat in [16, 24, 36] {
            let portrait = TeleprompterPanelLayout(
                containerSize: CGSize(width: 390, height: 540), requestedScale: 1, requestedFontSize: fontSize
            )
            XCTAssertEqual(portrait.fontSize, fontSize)
            assertFitsFourLines(portrait)

            let compact = TeleprompterPanelLayout(
                containerSize: CGSize(width: 320, height: 180), requestedScale: 1, requestedFontSize: fontSize
            )
            XCTAssertLessThanOrEqual(compact.fontSize, fontSize)
            assertFitsFourLines(compact)
        }
    }

    @MainActor
    private func assertFitsFourLines(_ layout: TeleprompterPanelLayout, file: StaticString = #filePath, line: UInt = #line) {
        let handleHeight = layout.showsHandle ? TeleprompterPanelLayout.handleHeight : 0
        let textHeight = layout.panelSize.height - handleHeight
            - TeleprompterPanelLayout.actionRowHeight - 2 * layout.actionVerticalPadding
        let text = Text(verbatim: "First line\n第二行\n세 번째 줄\nFourth line")
            .font(.system(size: layout.fontSize, weight: .bold))
            .lineSpacing(layout.fontSize * TeleprompterPanelLayout.lineSpacingRatio)
            .fixedSize(horizontal: false, vertical: true)
        let measured = UIHostingController(rootView: text).sizeThatFits(
            in: CGSize(width: layout.panelSize.width - 44, height: 1_000)
        )
        XCTAssertGreaterThan(measured.height, 0, file: file, line: line)
        XCTAssertGreaterThanOrEqual(textHeight, measured.height, file: file, line: line)
    }

    private func assertFits(_ layout: TeleprompterPanelLayout, offset: CGSize, container: CGSize,
                            file: StaticString = #filePath, line: UInt = #line) {
        let center = layout.center(for: offset)
        let halfWidth = layout.panelSize.width * layout.scale / 2
        let halfHeight = layout.panelSize.height * layout.scale / 2
        XCTAssertGreaterThanOrEqual(center.x - halfWidth, 0, file: file, line: line)
        XCTAssertGreaterThanOrEqual(center.y - halfHeight, 0, file: file, line: line)
        XCTAssertLessThanOrEqual(center.x + halfWidth, container.width, file: file, line: line)
        XCTAssertLessThanOrEqual(center.y + halfHeight, container.height, file: file, line: line)
    }
}
