import Foundation
import CoreGraphics
import CoreImage
import ImageIO
import UniformTypeIdentifiers

struct RasterData {
    let pixels: Data
    let width: Int
    let height: Int
}
enum RasterCodec {
    static let maximumPixels = 33_554_432
    static let space = CGColorSpace(name: CGColorSpace.sRGB)!
    enum Failure: Error { case invalidRequest, invalidImage, invalidSize, encodingFailed }
    static func dimensions(_ width: Int, _ height: Int) throws {
        guard width > 0, height > 0, width <= maximumPixels, height <= maximumPixels, width <= maximumPixels / height else { throw Failure.invalidSize }
    }
    static func decode(_ data: Data) throws -> RasterData {
        guard data.count <= 50 * 1024 * 1024, let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = properties[kCGImagePropertyPixelWidth] as? Int, let h = properties[kCGImagePropertyPixelHeight] as? Int else { throw Failure.invalidImage }
        try dimensions(w, h)
        guard let original = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw Failure.invalidImage }
        let orientation = (properties[kCGImagePropertyOrientation] as? Int32) ?? 1
        let oriented = CIImage(cgImage: original).oriented(forExifOrientation: orientation)
        let context = CIContext(options: [.workingColorSpace: space, .outputColorSpace: space])
        guard let image = context.createCGImage(oriented, from: oriented.extent, format: .RGBA8, colorSpace: space) else { throw Failure.invalidImage }
        let width = image.width, height = image.height
        var pixels = Data(count: width * height * 4)
        let succeeded = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let bitmap = CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space, bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            bitmap.setBlendMode(.copy); bitmap.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height)); return true
        }
        guard succeeded else { throw Failure.invalidImage }
        // The shared compositor uses straight RGBA, matching the web server.
        pixels.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) in
            let bytes = buffer.bindMemory(to: UInt8.self)
            for i in stride(from: 0, to: bytes.count, by: 4) {
                let alpha = Int(bytes[i + 3]); if alpha > 0 && alpha < 255 { for c in 0..<3 { bytes[i + c] = UInt8(min(255, (Int(bytes[i + c]) * 255 + alpha / 2) / alpha)) } }
            }
        }
        return RasterData(pixels: pixels, width: width, height: height)
    }
    static func encode(_ raster: RasterData) throws -> Data {
        try dimensions(raster.width, raster.height)
        guard raster.pixels.count == raster.width * raster.height * 4 else { throw Failure.invalidSize }
        guard let provider = CGDataProvider(data: raster.pixels as CFData), let image = CGImage(width: raster.width, height: raster.height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: raster.width * 4, space: space, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else { throw Failure.encodingFailed }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil) else { throw Failure.encodingFailed }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { throw Failure.encodingFailed }; return output as Data
    }
    private enum Request { case decode(Data), encode(RasterData) }
    private static func readRequest(from input: FileHandle, limit: Int) throws -> Request {
        var json = Data()
        while let part = try input.read(upToCount: min(256 * 1024, limit - json.count)), !part.isEmpty {
            guard part.count < limit - json.count else { throw Failure.invalidRequest }
            json.append(part)
        }
        guard let request = try JSONSerialization.jsonObject(with: json) as? [String: Any],
              let operation = request["operation"] as? String, let encoded = request["data"] as? String,
              let bytes = Data(base64Encoded: encoded) else { throw Failure.invalidRequest }
        if operation == "decode" { return .decode(bytes) }
        guard operation == "encode", let width = request["width"] as? Int, let height = request["height"] as? Int else { throw Failure.invalidRequest }
        return .encode(RasterData(pixels: bytes, width: width, height: height))
    }
    static func response(to input: FileHandle, limit: Int = 200 * 1024 * 1024, write: (Data) throws -> Void) throws {
        let payload: Data
        switch try autoreleasepool(invoking: { try readRequest(from: input, limit: limit) }) {
        case .decode(let bytes):
            let raster = try decode(bytes)
            payload = raster.pixels
            try write(Data("{\"width\":\(raster.width),\"height\":\(raster.height),\"data\":\"".utf8))
        case .encode(let raster):
            payload = try encode(raster)
            try write(Data("{\"data\":\"".utf8))
        }
        // Base64 is JSON-safe. Whole triples prevent padding between chunks and
        // avoid retaining a 171 MiB string plus its serialized copy at the pixel limit.
        let chunkSize = 3 * 256 * 1024
        for start in stride(from: payload.startIndex, to: payload.endIndex, by: chunkSize) {
            try autoreleasepool {
                let end = min(payload.endIndex, start + chunkSize)
                try write(payload[start..<end].base64EncodedData())
            }
        }
        try write(Data("\"}".utf8))
    }
    static func run() -> Int32 {
        do {
            let output = FileHandle.standardOutput
            try response(to: .standardInput) { try output.write(contentsOf: $0) }
            return 0
        } catch { return 1 }
    }
}
