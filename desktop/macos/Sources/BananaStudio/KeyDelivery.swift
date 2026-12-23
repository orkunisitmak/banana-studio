import Foundation

/// The gallery works without provider keys, and a Keychain prompt can wait for
/// minutes. Read the keys off the main thread, in order, and pass them on once
/// the workspace is ready. Call from the main thread.
final class KeyDelivery {
    private let reader = DispatchQueue(label: "com.bananastudio.provider-keys", qos: .userInitiated)
    private let read: () -> KeyVault.Contents
    private let deliver: (KeyVault.Contents) -> Void
    private var ready = false
    private var waiting: [KeyVault.Contents] = []

    init(read: @escaping () -> KeyVault.Contents = { KeyVault.all() }, deliver: @escaping (KeyVault.Contents) -> Void) {
        self.read = read
        self.deliver = deliver
    }
    /// Name the keys the user just deleted: an incomplete read cannot show that they are gone.
    func refresh(removed: [ProviderKey] = []) {
        reader.async { [weak self, read] in
            var contents = read()
            contents.removed = removed.map(\.rawValue)
            DispatchQueue.main.async { self?.finish(contents) }
        }
    }
    func workspaceReady() {
        ready = true
        waiting.forEach(deliver)
        waiting = []
    }
    private func finish(_ contents: KeyVault.Contents) {
        if ready { deliver(contents) } else { waiting.append(contents) }
    }
}
