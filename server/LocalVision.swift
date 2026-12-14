import Foundation
import Vision
import CoreImage
import ImageIO

// One bounded image per process. No paths, user code, network or file output.
struct LocalFailure: Error {}
func perform() throws -> [String: Any] {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let w = properties[kCGImagePropertyPixelWidth] as? Int, let h = properties[kCGImagePropertyPixelHeight] as? Int,
          w > 0, h > 0, w <= 2048, h <= 2048,
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
          else { throw LocalFailure() }
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    if CommandLine.arguments.last == "mask" {
        if #available(macOS 14.0, *) {
            let request = VNGenerateForegroundInstanceMaskRequest()
            try handler.perform([request])
            guard let first = request.results?.first, !first.allInstances.isEmpty else { throw LocalFailure() }
            let buffer = try first.generateScaledMaskForImage(forInstances: first.allInstances, from: handler)
            let mask = CIImage(cvPixelBuffer: buffer)
            let context = CIContext(options: [.useSoftwareRenderer: true])
            guard let png = context.pngRepresentation(of: mask, format: .L8, colorSpace: CGColorSpaceCreateDeviceGray()) else { throw LocalFailure() }
            return ["mask": png.base64EncodedString()]
        }
        throw LocalFailure()
    }
    throw LocalFailure()
}
do {
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: perform()))
} catch {
    FileHandle.standardError.write(Data("Local vision unavailable".utf8))
    exit(1)
}
