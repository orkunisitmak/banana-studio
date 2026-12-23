import XCTest
@testable import BananaStudio

final class PendingDownloadTests: XCTestCase {
    func testAFinishedDownloadReplacesTheOldFileAndAFailedOneKeepsIt() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let target = folder.appendingPathComponent("cover.png")

        for content in ["first", "second"] {
            let download = PendingDownload(target: target)
            XCTAssertFalse(FileManager.default.fileExists(atPath: download.temporary.path), "WKDownload needs a new path")
            try Data(content.utf8).write(to: download.temporary)
            try download.save()
            XCTAssertEqual(try String(contentsOf: target, encoding: .utf8), content)
        }
        let interrupted = PendingDownload(target: target)
        try Data("par".utf8).write(to: interrupted.temporary)
        interrupted.discard()
        XCTAssertThrowsError(try PendingDownload(target: target).save())
        XCTAssertEqual(try String(contentsOf: target, encoding: .utf8), "second")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), ["cover.png"])
    }
}
