import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import Foundation

// Rasterize Trainkit's existing vector mark as an opaque App Store icon.
let destination = CommandLine.arguments.dropFirst().first ?? "ios/Trainkit/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
let cg = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 1024 * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
cg.setFillColor(CGColor(red: 21 / 255, green: 61 / 255, blue: 55 / 255, alpha: 1))
cg.fill(CGRect(x: 0, y: 0, width: 1024, height: 1024))
cg.translateBy(x: 0, y: 1024)
cg.scaleBy(x: 2, y: -2)
cg.setFillColor(CGColor(red: 217 / 255, green: 240 / 255, blue: 120 / 255, alpha: 1))
for points: [CGPoint] in [
    [.init(x:132,y:155),.init(x:383,y:155),.init(x:383,y:218),.init(x:290,y:218),.init(x:290,y:360),.init(x:224,y:360),.init(x:224,y:218),.init(x:132,y:218)],
    [.init(x:303,y:276),.init(x:353,y:226),.init(x:397,y:270),.init(x:347,y:320)]
] {
    cg.beginPath(); cg.move(to: points[0])
    for point in points.dropFirst() { cg.addLine(to: point) }
    cg.closePath(); cg.fillPath()
}
try FileManager.default.createDirectory(at: URL(fileURLWithPath: destination).deletingLastPathComponent(), withIntermediateDirectories: true)
let output = CGImageDestinationCreateWithURL(URL(fileURLWithPath: destination) as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(output, cg.makeImage()!, nil)
guard CGImageDestinationFinalize(output) else { fatalError("Could not write icon.") }
print("Wrote opaque 1024 × 1024 Trainkit icon.")
