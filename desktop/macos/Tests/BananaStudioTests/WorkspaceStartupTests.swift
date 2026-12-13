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
    func testStoppingCancelsDeadlineAndLateProcessEvents() {
        let expired = expectation(description: "no timeout after shutdown"); expired.isInverted = true
        let startup = WorkspaceStartup(timeout: 0.01) { expired.fulfill() }
        startup.stop()
        wait(for: [expired], timeout: 0.04)
        XCTAssertEqual(startup.state, .stopped)
        XCTAssertFalse(startup.ready()); XCTAssertFalse(startup.fail())
    }
}
