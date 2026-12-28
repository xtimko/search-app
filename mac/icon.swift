import AppKit
// Иконка: белая плитка и размер. swift icon.swift <папка.iconset>
let out = CommandLine.arguments[1]
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    let s = CGFloat(px)
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let r = NSRect(x: s * 0.1, y: s * 0.1, width: s * 0.8, height: s * 0.8)
    let tile = NSBezierPath(roundedRect: r, xRadius: s * 0.18, yRadius: s * 0.18)
    NSColor(white: 0.98, alpha: 1).setFill()
    tile.fill()
    NSColor(white: 0, alpha: 0.12).setStroke()
    tile.lineWidth = max(1, s / 512)
    tile.stroke()
    let text = NSAttributedString(string: "42", attributes: [.font: NSFont.systemFont(ofSize: s * 0.4, weight: .medium), .foregroundColor: NSColor(white: 0.07, alpha: 1), .kern: -s * 0.02])
    let b = text.size()
    text.draw(at: NSPoint(x: (s - b.width) / 2 + s * 0.005, y: (s - b.height) / 2))
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
