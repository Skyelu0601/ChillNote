import SwiftUI

struct AboutView: View {
    @Environment(\.dismiss) var dismiss

    private var versionString: String {
        let shortVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let buildNumber = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
        if let buildNumber, !buildNumber.isEmpty {
            return "\(shortVersion) (\(buildNumber))"
        }
        return shortVersion
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    VStack(spacing: 10) {
                        Text(L10n.text("about.brand"))
                            .font(.system(size: 32, weight: .bold, design: .rounded))
                            .foregroundColor(.textMain)

                        Text(L10n.text("about.subtitle"))
                            .font(.body)
                            .foregroundColor(.textSub)
                            .multilineTextAlignment(.center)

                        Text(L10n.text("about.version", versionString))
                            .font(.footnote.weight(.medium))
                            .foregroundColor(.textSub)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Color.white)
                            .clipShape(Capsule())
                            .overlay(
                                Capsule()
                                    .stroke(Color.black.opacity(0.06), lineWidth: 1)
                            )
                            .padding(.top, 4)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 20)

                    Text(L10n.text("about.intro"))
                        .font(.body)
                        .foregroundColor(.textMain)
                        .lineSpacing(4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(20)
                        .background(Color.white)
                        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 20, style: .continuous)
                                .stroke(Color.black.opacity(0.04), lineWidth: 1)
                        )
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 32)
            }
            .background(Color.bgPrimary.ignoresSafeArea())
            .navigationTitle(L10n.text("settings.support.about"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(action: { dismiss() }) {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(Color.textSub.opacity(0.5))
                            .font(.system(size: 24))
                    }
                    .accessibilityLabel(L10n.text("common.close"))
                }
            }
        }
    }
}

#Preview {
    AboutView()
}
