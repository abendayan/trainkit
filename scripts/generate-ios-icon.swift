import Foundation
import CoreGraphics
import ImageIO

// The approved raster artwork is the canonical full-bleed, opaque RGB asset.
// Keep exports byte-identical; Apple applies the home-screen corner mask.
let source = URL(fileURLWithPath: "branding/trainkit-flow-1024.png")
let destination = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? "ios/Trainkit/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png")
guard let imageSource = CGImageSourceCreateWithURL(source as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(imageSource, 0, nil),
      image.width == 1024, image.height == 1024,
      image.alphaInfo == .none || image.alphaInfo == .noneSkipLast || image.alphaInfo == .noneSkipFirst else {
    fatalError("Expected the approved opaque 1024 × 1024 Trainkit artwork.")
}
try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
try Data(contentsOf: source).write(to: destination, options: .atomic)
print("Copied Trainkit's approved full-bleed App Store icon.")
