import Foundation
import CoreGraphics
import ImageIO

// Usage: swift scripts/make-icon.swift <source.png> <output-1024.png>
// Crops the artwork out of a generated icon image, removes the outer glow,
// rounds it with the Apple icon grid and writes a 1024×1024 PNG.

guard CommandLine.arguments.count >= 3 else {
  print("usage: swift scripts/make-icon.swift <source.png> <output.png>")
  exit(1)
}

let input = CommandLine.arguments[1]
let output = CommandLine.arguments[2]

guard
  let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: input) as CFURL, nil),
  let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
else {
  print("cannot read \(input)")
  exit(2)
}

let width = image.width
let height = image.height
let context = CGContext(
  data: nil,
  width: width,
  height: height,
  bitsPerComponent: 8,
  bytesPerRow: width * 4,
  space: CGColorSpaceCreateDeviceRGB(),
  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
)!
context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
let data = context.data!.assumingMemoryBound(to: UInt8.self)

var darkMinX = width, darkMinY = height, darkMaxX = 0, darkMaxY = 0, darkCount = 0
var colorMinX = width, colorMinY = height, colorMaxX = 0, colorMaxY = 0, colorCount = 0
for y in 0..<height {
  for x in 0..<width {
    let i = (y * width + x) * 4
    let r = Int(data[i]), g = Int(data[i + 1]), b = Int(data[i + 2]), a = Int(data[i + 3])
    let lo = min(r, min(g, b))
    let hi = max(r, max(g, b))
    if a <= 16 { continue }
    if hi < 130 {
      darkCount += 1
      darkMinX = min(darkMinX, x); darkMaxX = max(darkMaxX, x)
      darkMinY = min(darkMinY, y); darkMaxY = max(darkMaxY, y)
    }
    if lo < 200 && hi - lo > 30 {
      colorCount += 1
      colorMinX = min(colorMinX, x); colorMaxX = max(colorMaxX, x)
      colorMinY = min(colorMinY, y); colorMaxY = max(colorMaxY, y)
    }
  }
}

let total = width * height
let useDark = darkCount > total / 20
let minX = useDark ? darkMinX : colorMinX
let minY = useDark ? darkMinY : colorMinY
let maxX = useDark ? darkMaxX : colorMaxX
let maxY = useDark ? darkMaxY : colorMaxY
let boxWidth = maxX - minX + 1
let boxHeight = maxY - minY + 1
let side = min(boxWidth, boxHeight)
guard side > 128 else {
  print("could not detect icon artwork in \(input)")
  exit(3)
}

// The generated art usually carries a drop shadow to the bottom-right.
// Align to the top-left of the detected artwork and trim 3% of glow.
let inset = Int(Double(side) * 0.03)
let cropSide = side - inset * 2
let cropRect = CGRect(x: minX + inset, y: minY + inset, width: cropSide, height: cropSide)
guard let cropped = image.cropping(to: cropRect) else {
  print("crop failed")
  exit(4)
}

let size = 1024
let content = 824
let margin = (size - content) / 2
let radius = Double(content) * 0.225
let outContext = CGContext(
  data: nil,
  width: size,
  height: size,
  bitsPerComponent: 8,
  bytesPerRow: size * 4,
  space: CGColorSpaceCreateDeviceRGB(),
  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
)!
outContext.interpolationQuality = .high
let contentRect = CGRect(x: margin, y: margin, width: content, height: content)
let clipPath = CGPath(
  roundedRect: contentRect,
  cornerWidth: radius,
  cornerHeight: radius,
  transform: nil
)
outContext.addPath(clipPath)
outContext.clip()
outContext.draw(cropped, in: contentRect)

let outImage = outContext.makeImage()!
let destination = CGImageDestinationCreateWithURL(
  URL(fileURLWithPath: output) as CFURL,
  "public.png" as CFString,
  1,
  nil
)!
CGImageDestinationAddImage(destination, outImage, nil)
CGImageDestinationFinalize(destination)
print("wrote \(output) (source artwork \(cropSide)px)")
