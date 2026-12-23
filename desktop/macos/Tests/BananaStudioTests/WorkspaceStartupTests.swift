import AppKit
import XCTest
@testable import BananaStudio

final class WorkspaceStartupTests: XCTestCase {
    func testOnlyTheRunningWorkspaceMainFrameCanRequestConfirmation() throws {
        let origin = try XCTUnwrap(URL(string: "http://127.0.0.1:49152"))
        let main = WorkspaceFrame(isMainFrame: true, scheme: "http", host: "127.0.0.1", port: 49152)
        XCTAssertTrue(main.isTrusted(by: origin))
        XCTAssertFalse(main.isTrusted(by: nil))
        XCTAssertFalse(WorkspaceFrame(isMainFrame: false, scheme: "http", host: "127.0.0.1", port: 49152).isTrusted(by: origin))
        XCTAssertFalse(main.isTrusted(by: URL(string: "https://127.0.0.1:49152")))
        XCTAssertFalse(main.isTrusted(by: URL(string: "http://localhost:49152")))
        XCTAssertFalse(main.isTrusted(by: URL(string: "http://127.0.0.1:49153")))
    }

    func testRecoveryRestoresGalleryWithoutReplayingBootstrapOrLooping() throws {
        var recovery = WorkspaceRecovery()
        let page = try XCTUnwrap(URL(string: "http://127.0.0.1:49152/#folder=gallery&image=photo"))
        let bootstrap = try XCTUnwrap(URL(string: "/local/bootstrap", relativeTo: page)?.absoluteURL)
        XCTAssertNil(recovery.request(for: bootstrap, now: 0))
        let request = try XCTUnwrap(recovery.request(for: page, now: 1))
        XCTAssertEqual(request.url, page)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertNil(request.value(forHTTPHeaderField: "X-Banana-Bootstrap"))
        XCTAssertNil(recovery.request(for: page, now: 2))
        XCTAssertEqual(recovery.request(for: page, now: 60)?.url, page)
    }

    @MainActor func testOnlyExplicitAcceptanceConfirmsAndClosingWinsOverLateResponses() async {
        _ = NSApplication.shared
        let message = "Delete “Été” permanently?"
        var replies: [Bool] = []
        let dialog = WorkspaceConfirmation(message: message) { replies.append($0) }
        XCTAssertEqual(dialog.alert.messageText, message)
        XCTAssertEqual(dialog.alert.buttons.first?.keyEquivalent, "\u{1b}")
        XCTAssertEqual(dialog.alert.buttons.last?.keyEquivalent, "")
        dialog.cancel()
        dialog.finish(.alertSecondButtonReturn)
        XCTAssertEqual(replies, [false])

        for response: NSApplication.ModalResponse in [.alertFirstButtonReturn, .abort, .alertSecondButtonReturn] {
            let next = WorkspaceConfirmation(message: message) { replies.append($0) }
            next.finish(response)
            next.cancel()
        }
        XCTAssertEqual(replies, [false, false, false, true])
    }

    func testTimeoutFailsOnceAndIgnoresALateReadyOrFailure() {
        let expired = expectation(description: "startup expires once")
        let startup = WorkspaceStartup(timeout: 0.01) { expired.fulfill() }
        wait(for: [expired], timeout: 1)
        XCTAssertEqual(startup.state, .failed)
        XCTAssertFalse(startup.ready()); XCTAssertFalse(startup.fail())
    }
    func testReadyCancelsDeadlineAndRuntimeFailureIsReportedOnce() {
        let expired = expectation(description: "no timeout after readiness"); expired.isInverted = true
        let startup = WorkspaceStartup(timeout: 0.01) { expired.fulfill() }
        XCTAssertTrue(startup.ready()); XCTAssertFalse(startup.ready())
        wait(for: [expired], timeout: 0.04)
        XCTAssertEqual(startup.state, .ready)
        XCTAssertTrue(startup.fail()); XCTAssertFalse(startup.fail())
    }
    func testASlowKeychainNeverBlocksStartupAndItsKeysArriveOnceTheWorkspaceIsReady() {
        let prompt = DispatchSemaphore(value: 0), delivered = expectation(description: "keys delivered")
        var received: [KeyVault.Contents] = []
        let answer = KeyVault.all { key in
            if key == .fal { throw KeyVault.VaultError.unavailable }
            return key == .openAI ? "synthetic-test-value" : nil
        }
        XCTAssertEqual(answer, KeyVault.Contents(keys: ["OPENAI_API_KEY": "synthetic-test-value"], complete: false))
        let keys = KeyDelivery(read: { prompt.wait(); return answer }) { received.append($0); delivered.fulfill() }
        let startup = WorkspaceStartup(timeout: 1) { XCTFail("The Keychain prompt held up startup") }
        keys.refresh()
        XCTAssertTrue(startup.ready())
        keys.workspaceReady()
        XCTAssertEqual(received, [])
        prompt.signal()
        wait(for: [delivered], timeout: 1)
        XCTAssertEqual(received, [answer])
    }
    func testKeysReadBeforeTheWorkspaceIsReadyWaitForItInOrderAndNameDeletedKeys() {
        // Reads run one after another, so the third one starts when two results are on their way.
        let read = expectation(description: "keys read"); read.expectedFulfillmentCount = 3
        var received: [KeyVault.Contents] = []
        let keys = KeyDelivery(read: { read.fulfill(); return KeyVault.Contents(complete: false) }) { received.append($0) }
        keys.refresh()
        keys.refresh(removed: [.fal])
        keys.refresh()
        wait(for: [read], timeout: 1)
        let settled = expectation(description: "main queue drained")
        DispatchQueue.main.async { DispatchQueue.main.async { settled.fulfill() } }
        wait(for: [settled], timeout: 1)
        XCTAssertEqual(received, [])
        keys.workspaceReady()
        XCTAssertEqual(received.prefix(2).map(\.removed), [[], ["FAL_KEY"]])
    }
    func testStoppingCancelsDeadlineAndLateProcessEvents() {
        let expired = expectation(description: "no timeout after shutdown"); expired.isInverted = true
        let startup = WorkspaceStartup(timeout: 0.01) { expired.fulfill() }
        startup.stop()
        wait(for: [expired], timeout: 0.04)
        XCTAssertEqual(startup.state, .stopped)
        XCTAssertFalse(startup.ready()); XCTAssertFalse(startup.fail())
    }
}
