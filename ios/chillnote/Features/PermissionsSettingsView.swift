import AVFoundation
import Photos
import SwiftUI
import UIKit
import UserNotifications

struct PermissionsSettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var aiConsentManager: AIConsentManager

    @State private var microphoneStatus: PermissionAccessStatus = .notDetermined
    @State private var cameraStatus: PermissionAccessStatus = .notDetermined
    @State private var notificationsStatus: PermissionAccessStatus = .notDetermined
    @State private var photosStatus: PermissionAccessStatus = .notDetermined
    @State private var showAIConsentSheet = false
    @State private var consentSheetHeight: CGFloat = 460

    private var aiConsentToggleBinding: Binding<Bool> {
        Binding(
            get: { aiConsentManager.hasAcceptedConsent },
            set: { newValue in
                if newValue {
                    showAIConsentSheet = true
                } else {
                    aiConsentManager.revokeConsent()
                }
            }
        )
    }

    var body: some View {
        ZStack {
            Color.bgPrimary.ignoresSafeArea()

            VStack(spacing: 0) {
                header

                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        dataAndAISection
                        devicePermissionsSection
                        systemSettingsButton
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 12)
                    .padding(.bottom, 40)
                }
            }
        }
        .navigationBarHidden(true)
        .task {
            await refreshDevicePermissions()
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                Task { await refreshDevicePermissions() }
            }
        }
        .sheet(isPresented: $showAIConsentSheet) {
            AIConsentSheet(
                consentManager: aiConsentManager,
                prompt: AIConsentManager.Prompt(trigger: .settings),
                measuredHeight: $consentSheetHeight,
                onAccept: {
                    aiConsentManager.acceptDirectly(trigger: .settings)
                    showAIConsentSheet = false
                },
                onDecline: {
                    showAIConsentSheet = false
                }
            )
            .presentationDetents([.height(min(max(consentSheetHeight, 360), 640))])
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            LiquidGlassCircleButton(
                systemImage: "chevron.left",
                size: 36,
                iconSize: 15,
                iconWeight: .semibold,
                accessibilityLabel: L10n.text("common.back"),
                action: { dismiss() }
            )

            Text(L10n.text("settings.permissions.title"))
                .font(.system(size: 20, weight: .bold))
                .tracking(-0.3)
                .foregroundColor(.textMain)

            Spacer()
        }
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .padding(.bottom, 12)
    }

    private var dataAndAISection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L10n.text("settings.permissions.section.data_ai"))
                .font(.caption.weight(.semibold))
                .foregroundColor(.textSub)
                .padding(.horizontal, 6)

            VStack(spacing: 0) {
                HStack(alignment: .center, spacing: 12) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 11, style: .continuous)
                            .fill(Color.brandBlueSoft)
                            .frame(width: 36, height: 36)
                        Image(systemName: "sparkles")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundColor(.brandBlueText)
                    }
                    .accessibilityHidden(true)

                    VStack(alignment: .leading, spacing: 3) {
                        Text(L10n.text("settings.permissions.ai_data.title"))
                            .font(.bodyMedium.weight(.semibold))
                            .foregroundColor(.textMain)
                        Text(L10n.text("settings.permissions.ai_data.subtitle"))
                            .font(.caption)
                            .foregroundColor(.textSub)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    Spacer(minLength: 8)

                    Toggle("", isOn: aiConsentToggleBinding)
                        .labelsHidden()
                        .tint(.accentPrimary)
                        .accessibilityLabel(L10n.text("settings.permissions.ai_data.title"))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
            }
            .editorialCardSurface(cornerRadius: 20)

            Text(L10n.text("settings.permissions.ai_data.footer"))
                .font(.caption)
                .foregroundColor(.textSub)
                .padding(.horizontal, 6)
        }
    }

    private var devicePermissionsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L10n.text("settings.permissions.section.device"))
                .font(.caption.weight(.semibold))
                .foregroundColor(.textSub)
                .padding(.horizontal, 6)

            VStack(spacing: 0) {
                DevicePermissionRow(
                    systemImage: "mic.fill",
                    iconBackground: .brandBlueSoft,
                    iconForeground: .brandBlueText,
                    title: L10n.text("settings.permissions.microphone.title"),
                    subtitle: L10n.text("settings.permissions.microphone.subtitle"),
                    status: microphoneStatus,
                    action: { handleMicrophoneTap() }
                )

                Divider().padding(.leading, 64)

                DevicePermissionRow(
                    systemImage: "video.fill",
                    iconBackground: .brandTealSoft,
                    iconForeground: .brandTealText,
                    title: L10n.text("settings.permissions.camera.title"),
                    subtitle: L10n.text("settings.permissions.camera.subtitle"),
                    status: cameraStatus,
                    action: { handleCameraTap() }
                )

                Divider().padding(.leading, 64)

                DevicePermissionRow(
                    systemImage: "bell.fill",
                    iconBackground: .brandHoneySoft,
                    iconForeground: .brandHoneyText,
                    title: L10n.text("settings.permissions.notifications.title"),
                    subtitle: L10n.text("settings.permissions.notifications.subtitle"),
                    status: notificationsStatus,
                    action: { handleNotificationsTap() }
                )

                Divider().padding(.leading, 64)

                DevicePermissionRow(
                    systemImage: "photo.fill",
                    iconBackground: .brandBlueSoft,
                    iconForeground: .brandBlueText,
                    title: L10n.text("settings.permissions.photos.title"),
                    subtitle: L10n.text("settings.permissions.photos.subtitle"),
                    status: photosStatus,
                    action: { handlePhotosTap() }
                )
            }
            .editorialCardSurface(cornerRadius: 20)

            Text(L10n.text("settings.permissions.device.footer"))
                .font(.caption)
                .foregroundColor(.textSub)
                .padding(.horizontal, 6)
        }
    }

    private var systemSettingsButton: some View {
        Button(action: openSystemSettings) {
            HStack(spacing: 10) {
                Image(systemName: "gearshape")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(.accentPrimaryText)
                Text(L10n.text("settings.permissions.open_system_settings"))
                    .font(.bodyMedium.weight(.semibold))
                    .foregroundColor(.accentPrimaryText)
                Spacer()
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.accentPrimaryText.opacity(0.75))
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 15)
        }
        .buttonStyle(.tactile)
        .editorialCardSurface(cornerRadius: 18)
    }

    private func refreshDevicePermissions() async {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            microphoneStatus = .allowed
        case .denied:
            microphoneStatus = .denied
        case .undetermined:
            microphoneStatus = .notDetermined
        @unknown default:
            microphoneStatus = .notDetermined
        }

        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            cameraStatus = .allowed
        case .denied, .restricted:
            cameraStatus = .denied
        case .notDetermined:
            cameraStatus = .notDetermined
        @unknown default:
            cameraStatus = .notDetermined
        }

        let notifSettings = await UNUserNotificationCenter.current().notificationSettings()
        switch notifSettings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            notificationsStatus = .allowed
        case .denied:
            notificationsStatus = .denied
        case .notDetermined:
            notificationsStatus = .notDetermined
        @unknown default:
            notificationsStatus = .notDetermined
        }

        switch PHPhotoLibrary.authorizationStatus(for: .addOnly) {
        case .authorized, .limited:
            photosStatus = .allowed
        case .denied, .restricted:
            photosStatus = .denied
        case .notDetermined:
            photosStatus = .notDetermined
        @unknown default:
            photosStatus = .notDetermined
        }
    }

    private func handleMicrophoneTap() {
        if microphoneStatus == .notDetermined {
            Task {
                _ = await AVAudioApplication.requestRecordPermission()
                await refreshDevicePermissions()
            }
        } else {
            openSystemSettings()
        }
    }

    private func handleCameraTap() {
        if cameraStatus == .notDetermined {
            Task {
                _ = await AVCaptureDevice.requestAccess(for: .video)
                await refreshDevicePermissions()
            }
        } else {
            openSystemSettings()
        }
    }

    private func handleNotificationsTap() {
        if notificationsStatus == .notDetermined {
            Task {
                await PushNotificationManager.shared.requestImportCompletionAlerts()
                await refreshDevicePermissions()
            }
        } else {
            openSystemSettings()
        }
    }

    private func handlePhotosTap() {
        if photosStatus == .notDetermined {
            Task {
                _ = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
                await refreshDevicePermissions()
            }
        } else {
            openSystemSettings()
        }
    }

    private func openSystemSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }
}

private enum PermissionAccessStatus {
    case allowed
    case denied
    case notDetermined

    var isAllowed: Bool {
        self == .allowed
    }

    var label: String {
        switch self {
        case .allowed:
            return L10n.text("settings.permissions.status.allowed")
        case .denied, .notDetermined:
            return L10n.text("settings.permissions.status.not_allowed")
        }
    }
}

private struct DevicePermissionRow: View {
    let systemImage: String
    let iconBackground: Color
    let iconForeground: Color
    let title: String
    let subtitle: String
    let status: PermissionAccessStatus
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .center, spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .fill(iconBackground)
                        .frame(width: 36, height: 36)
                    Image(systemName: systemImage)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(iconForeground)
                }
                .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.bodyMedium.weight(.semibold))
                        .foregroundColor(.textMain)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundColor(.textSub)
                        .fixedSize(horizontal: false, vertical: true)
                }

                Spacer(minLength: 8)

                Text(status.label)
                    .font(.caption.weight(.semibold))
                    .foregroundColor(status.isAllowed ? .brandTealText : .textSub)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(
                        status.isAllowed ? Color.brandTealSoft : Color.bgPrimary,
                        in: Capsule()
                    )

                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.textTertiary)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.tactile)
    }
}
