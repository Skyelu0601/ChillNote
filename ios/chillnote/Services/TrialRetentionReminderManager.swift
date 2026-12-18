import Foundation
import OSLog
import UserNotifications

enum TrialRetentionReminderStep: String, CaseIterable, Equatable {
    case day2
    case day5

    var requestIdentifier: String {
        "trial_retention.\(rawValue)"
    }

    var titleKey: String {
        switch self {
        case .day2: return "trial_retention.day2.title"
        case .day5: return "trial_retention.day5.title"
        }
    }

    var bodyKey: String {
        switch self {
        case .day2: return "trial_retention.day2.body"
        case .day5: return "trial_retention.day5.body"
        }
    }

    /// Days before trial expiration to fire (for a 7-day trial: Day 2 = -5d, Day 5 = -2d).
    var daysBeforeExpiration: Int {
        switch self {
        case .day2: return 5
        case .day5: return 2
        }
    }
}

struct PlannedTrialRetentionReminder: Equatable {
    let step: TrialRetentionReminderStep
    let fireDate: Date
    let localDayKey: String
}

enum TrialRetentionReminderPlanner {
    private static let minimumLeadTimeSeconds: TimeInterval = 5 * 60
    private static let earliestHour = 10
    private static let latestHour = 20

    static func localDayKey(for date: Date, calendar: Calendar = .current) -> String {
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        let year = components.year ?? 0
        let month = components.month ?? 0
        let day = components.day ?? 0
        return String(format: "%04d-%02d-%02d", year, month, day)
    }

    static func plan(
        isActiveTrial: Bool,
        expiresAt: Date?,
        now: Date = Date(),
        lastCreationDayKey: String? = nil,
        calendar: Calendar = .current
    ) -> [PlannedTrialRetentionReminder] {
        guard isActiveTrial, let expiresAt, expiresAt > now else { return [] }

        return TrialRetentionReminderStep.allCases.compactMap { step in
            guard let rawTarget = calendar.date(byAdding: .day, value: -step.daysBeforeExpiration, to: expiresAt) else {
                return nil
            }
            let clamped = clampToPoliteDaytime(rawTarget, calendar: calendar)
            guard clamped.timeIntervalSince(now) >= minimumLeadTimeSeconds,
                  clamped < expiresAt else {
                return nil
            }
            let dayKey = localDayKey(for: clamped, calendar: calendar)
            if let lastCreationDayKey, lastCreationDayKey == dayKey {
                return nil
            }
            return PlannedTrialRetentionReminder(step: step, fireDate: clamped, localDayKey: dayKey)
        }
    }

    private static func clampToPoliteDaytime(_ date: Date, calendar: Calendar) -> Date {
        let hour = calendar.component(.hour, from: date)
        if hour < earliestHour {
            return calendar.date(bySettingHour: earliestHour, minute: 0, second: 0, of: date) ?? date
        }
        if hour >= latestHour {
            guard let nextDay = calendar.date(byAdding: .day, value: 1, to: date) else { return date }
            return calendar.date(bySettingHour: earliestHour, minute: 0, second: 0, of: nextDay) ?? date
        }
        return date
    }
}

@MainActor
final class TrialRetentionReminderManager {
    static let shared = TrialRetentionReminderManager()

    private static let logger = Logger(subsystem: "com.chillnote.app", category: "trial-retention")
    private static let userDefaultsPrefix = "trialRetentionReminder."
    private static let lastCreationDayKeyStorageKey = userDefaultsPrefix + "lastCreationDayKey"
    private static let scheduledStateKey = userDefaultsPrefix + "scheduledState"
    private static let scheduledDayKeyPrefix = userDefaultsPrefix + "scheduledDayKey."

    private let userDefaults: UserDefaults
    private let calendar: Calendar
    private var scheduleTask: Task<Void, Never>?
    private var scheduleGeneration = 0
    private var lastTrialState: (userID: String, isActiveTrial: Bool, expiresAt: Date)?

    init(userDefaults: UserDefaults = .standard, calendar: Calendar = .current) {
        self.userDefaults = userDefaults
        self.calendar = calendar
    }

    func syncTrialState(userID: String?, isActiveTrial: Bool, expiresAt: Date?, now: Date = Date()) {
        guard isActiveTrial, let userID, !userID.isEmpty, let expiresAt, expiresAt > now else {
            lastTrialState = nil
            cancelAll()
            return
        }

        lastTrialState = (userID, true, expiresAt)
        let normalizedUserID = userID.lowercased()
        let lastCreationDayKey = userDefaults.string(forKey: Self.lastCreationDayKeyStorageKey)
        let planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial: true,
            expiresAt: expiresAt,
            now: now,
            lastCreationDayKey: lastCreationDayKey,
            calendar: calendar
        )
        let fingerprint = "\(normalizedUserID)|\(Int(expiresAt.timeIntervalSince1970))|\(planned.map { "\($0.step.rawValue):\($0.localDayKey)" }.joined(separator: ","))"
        if userDefaults.string(forKey: Self.scheduledStateKey) == fingerprint {
            return
        }

        scheduleGeneration &+= 1
        let generation = scheduleGeneration
        scheduleTask?.cancel()
        scheduleTask = Task {
            await applySchedule(planned: planned, fingerprint: fingerprint, generation: generation)
        }
    }

    func resyncIfAuthorized() {
        guard let state = lastTrialState else { return }
        userDefaults.removeObject(forKey: Self.scheduledStateKey)
        syncTrialState(
            userID: state.userID,
            isActiveTrial: state.isActiveTrial,
            expiresAt: state.expiresAt
        )
    }

    func recordCreationActivity(now: Date = Date()) {
        scheduleGeneration &+= 1
        scheduleTask?.cancel()
        scheduleTask = nil
        let todayKey = TrialRetentionReminderPlanner.localDayKey(for: now, calendar: calendar)
        userDefaults.set(todayKey, forKey: Self.lastCreationDayKeyStorageKey)
        userDefaults.removeObject(forKey: Self.scheduledStateKey)

        let idsToCancel = TrialRetentionReminderStep.allCases.compactMap { step -> String? in
            let scheduledDay = userDefaults.string(forKey: Self.scheduledDayKeyPrefix + step.rawValue)
            return scheduledDay == todayKey ? step.requestIdentifier : nil
        }
        guard !idsToCancel.isEmpty else { return }

        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: idsToCancel)
        for step in TrialRetentionReminderStep.allCases where idsToCancel.contains(step.requestIdentifier) {
            userDefaults.removeObject(forKey: Self.scheduledDayKeyPrefix + step.rawValue)
        }
    }

    func cancelAll() {
        scheduleGeneration &+= 1
        scheduleTask?.cancel()
        scheduleTask = nil
        let identifiers = TrialRetentionReminderStep.allCases.map(\.requestIdentifier)
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: identifiers)
        userDefaults.removeObject(forKey: Self.scheduledStateKey)
        for step in TrialRetentionReminderStep.allCases {
            userDefaults.removeObject(forKey: Self.scheduledDayKeyPrefix + step.rawValue)
        }
    }

    func clearAllData() {
        lastTrialState = nil
        cancelAll()
        userDefaults.removeObject(forKey: Self.lastCreationDayKeyStorageKey)
    }

    private func applySchedule(
        planned: [PlannedTrialRetentionReminder],
        fingerprint: String,
        generation: Int
    ) async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard !Task.isCancelled, scheduleGeneration == generation else { return }
        let allowed: Bool
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            allowed = true
        case .denied, .notDetermined:
            allowed = false
        @unknown default:
            allowed = false
        }

        let allIdentifiers = TrialRetentionReminderStep.allCases.map(\.requestIdentifier)
        center.removePendingNotificationRequests(withIdentifiers: allIdentifiers)
        for step in TrialRetentionReminderStep.allCases {
            userDefaults.removeObject(forKey: Self.scheduledDayKeyPrefix + step.rawValue)
        }

        guard allowed else { return }

        var hadSchedulingFailure = false
        for item in planned {
            guard !Task.isCancelled, scheduleGeneration == generation else { return }
            let content = UNMutableNotificationContent()
            content.title = L10n.text(item.step.titleKey)
            content.body = L10n.text(item.step.bodyKey)
            content.sound = .default
            content.userInfo = [
                "kind": "trial_retention",
                "route": "home"
            ]

            let components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: item.fireDate)
            let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
            let request = UNNotificationRequest(
                identifier: item.step.requestIdentifier,
                content: content,
                trigger: trigger
            )
            do {
                try await center.add(request)
                guard !Task.isCancelled, scheduleGeneration == generation else {
                    center.removePendingNotificationRequests(withIdentifiers: [item.step.requestIdentifier])
                    return
                }
                userDefaults.set(item.localDayKey, forKey: Self.scheduledDayKeyPrefix + item.step.rawValue)
            } catch {
                hadSchedulingFailure = true
                Self.logger.error("Failed to schedule trial reminder \(item.step.rawValue, privacy: .public): \(error.localizedDescription, privacy: .public)")
            }
        }
        if !hadSchedulingFailure, !Task.isCancelled, scheduleGeneration == generation {
            userDefaults.set(fingerprint, forKey: Self.scheduledStateKey)
        }
    }
}
