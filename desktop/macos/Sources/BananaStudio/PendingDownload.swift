import Foundation

/// WKDownload never finishes when its destination already exists. Receive the
/// file next to the chosen one and swap it in only when it is complete, so a
/// failed download leaves the earlier file untouched.
struct PendingDownload {
    let target: URL
    let temporary: URL

    init(target: URL) {
        self.target = target
        temporary = target.deletingLastPathComponent().appendingPathComponent(".\(UUID().uuidString).download")
    }
    func save() throws {
        do {
            if FileManager.default.fileExists(atPath: target.path) {
                _ = try FileManager.default.replaceItemAt(target, withItemAt: temporary)
            } else {
                try FileManager.default.moveItem(at: temporary, to: target)
            }
        } catch { discard(); throw error }
    }
    func discard() { try? FileManager.default.removeItem(at: temporary) }
}
