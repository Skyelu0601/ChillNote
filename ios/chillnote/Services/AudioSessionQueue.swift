import Foundation

enum AudioSessionQueue {
    static let queue = DispatchQueue(label: "com.chillnote.audio-session", qos: .userInitiated)

    static func run<Value: Sendable>(_ operation: @escaping @Sendable () throws -> Value) async throws -> Value {
        try await withCheckedThrowingContinuation { continuation in
            queue.async {
                continuation.resume(with: Result(catching: operation))
            }
        }
    }
}
