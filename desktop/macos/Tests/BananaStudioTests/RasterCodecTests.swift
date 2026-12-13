import XCTest
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
@testable import BananaStudio

final class RasterCodecTests: XCTestCase {
    func testOpaquePixelsAndTopLeftCoordinatesSurvivePNGEncoding() throws {
        let pixels = Data([255,0,0,255, 0,255,0,255, 0,0,255,255, 255,255,0,255])
        let png = try RasterCodec.encode(RasterData(pixels: pixels, width: 2, height: 2))
        let result = try RasterCodec.decode(png)
        XCTAssertEqual(result.width, 2); XCTAssertEqual(result.height, 2)
        XCTAssertEqual(result.pixels, pixels)
    }
    private func requestPipe(_ request: Data) throws -> Pipe {
        let pipe = Pipe()
        try pipe.fileHandleForWriting.write(contentsOf: request)
        try pipe.fileHandleForWriting.close()
        return pipe
    }
    func testWhitePixelsStayCompactAndIntactAcrossBase64Chunks() throws {
        let pixels = Data(repeating: 255, count: 512 * 385 * 4)
        let png = try RasterCodec.encode(RasterData(pixels: pixels, width: 512, height: 385))
        let request = try JSONSerialization.data(withJSONObject: ["operation": "decode", "data": png.base64EncodedString()])
        let pipe = try requestPipe(request)
        var response = Data()
        try RasterCodec.response(to: pipe.fileHandleForReading) { response.append($0) }
        XCTAssertNil(response.range(of: Data("\\/".utf8)))
        let result = try XCTUnwrap(JSONSerialization.jsonObject(with: response) as? [String: Any])
        XCTAssertEqual(result["width"] as? Int, 512)
        XCTAssertEqual(result["height"] as? Int, 385)
        let encoded = try XCTUnwrap(result["data"] as? String)
        XCTAssertEqual(Data(base64Encoded: encoded), pixels)
    }
    func testCodecRejectsOversizedInputWithoutDrainingThePipe() throws {
        let pixels = Data([255, 0, 0, 255])
        let request = try JSONSerialization.data(withJSONObject: ["operation": "encode", "data": pixels.base64EncodedString(), "width": 1, "height": 1])
        let oversized = try requestPipe(request + Data([32]))
        var response = Data()
        XCTAssertThrowsError(try RasterCodec.response(to: oversized.fileHandleForReading, limit: request.count) { response.append($0) })
        XCTAssertTrue(response.isEmpty)
        XCTAssertEqual(try oversized.fileHandleForReading.readToEnd(), Data([32]))

        let valid = try requestPipe(request)
        try RasterCodec.response(to: valid.fileHandleForReading, limit: request.count + 1) { response.append($0) }
        let result = try XCTUnwrap(JSONSerialization.jsonObject(with: response) as? [String: String])
        let png = try XCTUnwrap(result["data"].flatMap { Data(base64Encoded: $0) })
        XCTAssertEqual(try RasterCodec.decode(png).pixels, pixels)
    }
    func testEXIFOrientationUsesTheDisplayedCanvas() throws {
        let pixels = Data([255,0,0,255, 0,255,0,255, 0,0,255,255, 255,255,0,255, 0,255,255,255, 255,0,255,255])
        let png = try RasterCodec.encode(RasterData(pixels: pixels, width: 2, height: 3))
        let source = CGImageSourceCreateWithData(png as CFData, nil)!
        let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
        let tiff = NSMutableData(), destination = CGImageDestinationCreateWithData(tiff, UTType.tiff.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(destination, image, [kCGImagePropertyOrientation: 6] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        let result = try RasterCodec.decode(tiff as Data)
        XCTAssertEqual(result.width, 3); XCTAssertEqual(result.height, 2)
        XCTAssertEqual(result.pixels, Data([0,255,255,255, 0,0,255,255, 255,0,0,255, 255,0,255,255, 255,255,0,255, 0,255,0,255]))
    }
    func testMalformedImagesAndOversizedCanvasesAreRejected() {
        XCTAssertThrowsError(try RasterCodec.decode(Data("not an image".utf8)))
        XCTAssertThrowsError(try RasterCodec.encode(RasterData(pixels: Data(), width: 100_000, height: 100_000)))
    }
}
