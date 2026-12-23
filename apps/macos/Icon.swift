import AppKit

let mark = NSImage(contentsOfFile: CommandLine.arguments[1])!
let output = URL(fileURLWithPath: CommandLine.arguments[2])
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        let n = CGFloat(pixels)
        let bounds = NSRect(x: 0, y: 0, width: n, height: n)
        NSColor(calibratedRed: 0.14, green: 0.28, blue: 0.93, alpha: 1).setFill()
        NSBezierPath(roundedRect: bounds.insetBy(dx: n*0.08, dy: n*0.08),
                     xRadius: n*0.19, yRadius: n*0.19).fill()
        mark.draw(in: bounds.insetBy(dx: n*0.20, dy: n*0.20))
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using: .png, properties: [:])!.write(to: output.appendingPathComponent(name))
    }
}
