import XCTest
@testable import chillnote

final class TrialRetentionReminderTests: XCTestCase {
    private var utcCalendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        return calendar
    }()

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        utcCalendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    func testActiveSevenDayTrialPlansDay2AndDay5Reminders() {
        let now = date(2026, 12, 16, 14, 0)
        let expiresAt = date(2026, 12, 23, 14, 0)

        let planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial: true,
            expiresAt: expiresAt,
            now: now,
            calendar: utcCalendar
        )

        XCTAssertEqual(planned.map(\.step), [.day2, .day5])
        XCTAssertEqual(planned[0].fireDate, date(2026, 12, 18, 14, 0))
        XCTAssertEqual(planned[1].fireDate, date(2026, 12, 21, 14, 0))
    }

    func testLateNightTrialClampsRemindersToPoliteMorningHour() {
        let now = date(2026, 12, 16, 23, 30)
        let expiresAt = date(2026, 12, 23, 23, 30)

        let planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial: true,
            expiresAt: expiresAt,
            now: now,
            calendar: utcCalendar
        )

        XCTAssertEqual(planned.map(\.step), [.day2, .day5])
        XCTAssertEqual(planned[0].fireDate, date(2026, 12, 19, 10, 0))
        XCTAssertEqual(planned[1].fireDate, date(2026, 12, 22, 10, 0))
    }

    func testSkipsReminderDayWhenUserAlreadyCreatedThatDay() {
        let now = date(2026, 12, 18, 9, 0)
        let expiresAt = date(2026, 12, 23, 14, 0)

        let planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial: true,
            expiresAt: expiresAt,
            now: now,
            lastCreationDayKey: "2026-12-18",
            calendar: utcCalendar
        )

        XCTAssertEqual(planned.map(\.step), [.day5])
    }

    func testInactiveOrExpiredTrialProducesNoReminders() {
        let now = date(2026, 12, 16, 14, 0)
        let expiresAt = date(2026, 12, 23, 14, 0)

        XCTAssertTrue(
            TrialRetentionReminderPlanner.plan(
                isActiveTrial: false,
                expiresAt: expiresAt,
                now: now,
                calendar: utcCalendar
            ).isEmpty
        )
        XCTAssertTrue(
            TrialRetentionReminderPlanner.plan(
                isActiveTrial: true,
                expiresAt: date(2026, 12, 15, 14, 0),
                now: now,
                calendar: utcCalendar
            ).isEmpty
        )
    }
}
