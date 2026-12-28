import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

// Всё про фото: подготовка для каталога и поиск похожих. Распознавание встроено
// в macOS (Vision), поэтому ничего не скачивается и фото не покидают компьютер.
enum Images {
    static let context = CIContext(options: [.cacheIntermediates: false])
    static let rgb = CGColorSpace(name: CGColorSpace.sRGB)!

    static func load(_ data: Data, max side: Int = 1600) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(src, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: side,
        ] as CFDictionary)
    }

    // Рисует картинку на белом листе нужного размера.
    static func canvas(_ w: Int, _ h: Int, _ draw: (CGContext) -> Void) -> CGImage? {
        guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        c.setFillColor(CGColor(gray: 1, alpha: 1))
        c.fill(CGRect(x: 0, y: 0, width: w, height: h))
        c.interpolationQuality = .high
        draw(c)
        return c.makeImage()
    }

    static func pixels(_ image: CGImage) -> (px: [UInt8], w: Int, h: Int) {
        let w = image.width, h = image.height
        var px = [UInt8](repeating: 255, count: w * h * 4)
        px.withUnsafeMutableBytes { p in
            let c = CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            c.setFillColor(CGColor(gray: 1, alpha: 1))
            c.fill(CGRect(x: 0, y: 0, width: w, height: h))
            c.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        return (px, w, h)
    }

    // Фото для каталога: без пустых полей (пары в сетке одного масштаба), почти
    // белая подложка доведена до белой, не крупнее 720 px.
    static func catalog(_ data: Data) -> (jpeg: Data, width: Int)? {
        guard let image = load(data, max: 2400) else { return nil }
        var (px, w, h) = pixels(image)
        let bg = (0..<3).map { Int(px[$0]) }
        func differs(_ x: Int, _ y: Int) -> Bool {
            let i = (y * w + x) * 4
            return (0..<3).contains { abs(Int(px[i + $0]) - bg[$0]) > 12 }
        }
        var top = 0, bottom = h - 1, left = 0, right = w - 1
        while top < bottom, !(0..<w).contains(where: { differs($0, top) }) { top += 1 }
        while bottom > top, !(0..<w).contains(where: { differs($0, bottom) }) { bottom -= 1 }
        while left < right, !(top...bottom).contains(where: { differs(left, $0) }) { left += 1 }
        while right > left, !(top...bottom).contains(where: { differs(right, $0) }) { right -= 1 }
        if right - left < 8 || bottom - top < 8 { (top, bottom, left, right) = (0, h - 1, 0, w - 1) }

        let corners = [(left, top), (right, top), (left, bottom), (right, bottom)].map { ($0.1 * w + $0.0) * 4 }
        let base = (0..<3).map { c in corners.map { Int(px[$0 + c]) }.min()! }
        if base.min()! >= 222 {
            for i in stride(from: 0, to: px.count, by: 4) { for c in 0..<3 { px[i + c] = UInt8(min(255, Int(px[i + c]) * 255 / base[c])) } }
        }
        let whole = px.withUnsafeMutableBytes { p in
            CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)?.makeImage()
        }
        guard let cut = whole?.cropping(to: CGRect(x: left, y: top, width: right - left + 1, height: bottom - top + 1)) else { return nil }
        let long = max(cut.width, cut.height)
        let k = min(1, 720 / Double(long))
        let out = canvas(max(1, Int(Double(cut.width) * k)), max(1, Int(Double(cut.height) * k))) { $0.draw(cut, in: CGRect(x: 0, y: 0, width: $0.width, height: $0.height)) }
        guard let out, let jpeg = encode(out) else { return nil }
        return (jpeg, long)
    }

    static func encode(_ image: CGImage, quality: Double = 0.84) -> Data? {
        let data = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? data as Data : nil
    }

    // Предмет, вырезанный из фона (с прозрачностью). nil — предмета не видно.
    static func cutout(_ image: CGImage) -> CGImage? {
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(cgImage: image)
        guard (try? handler.perform([request])) != nil, let mask = request.results?.first, !mask.allInstances.isEmpty,
              let buffer = try? mask.generateMaskedImage(ofInstances: mask.allInstances, from: handler, croppedToInstancesExtent: true) else { return nil }
        let ci = CIImage(cvPixelBuffer: buffer)
        guard ci.extent.width > 24, ci.extent.height > 24 else { return nil }
        return context.createCGImage(ci, from: ci.extent)
    }

    // Предмет на белом квадрате: так снимок с рук сравнивается с каталожным на равных.
    static func place(_ image: CGImage, turn: Double = 0, flip: Bool = false) -> CGImage? {
        let side = 448
        let k = Double(side) * 0.92 / Double(max(image.width, image.height))
        let w = Double(image.width) * k, h = Double(image.height) * k
        return canvas(side, side) {
            $0.translateBy(x: CGFloat(side / 2), y: CGFloat(side / 2))
            $0.rotate(by: turn)
            if flip { $0.scaleBy(x: -1, y: 1) }
            $0.draw(image, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        }
    }

    // Выравнивает свет: самые светлые места предмета приводит к почти белому,
    // чтобы тёплая лампа или тень не меняли «расцветку».
    static func level(_ image: CGImage) -> CGImage {
        var (px, w, h) = pixels(image)
        func empty(_ i: Int) -> Bool { min(px[i], px[i + 1], px[i + 2]) >= 252 }
        var hist = [[Int]](repeating: [Int](repeating: 0, count: 256), count: 3)
        var n = 0
        for i in stride(from: 0, to: px.count, by: 4) where !empty(i) {
            n += 1
            for c in 0..<3 { hist[c][Int(px[i + c])] += 1 }
        }
        if n < 100 { return image }
        let top = (0..<3).map { c -> Double in
            var sum = 0
            for v in stride(from: 255, through: 0, by: -1) { sum += hist[c][v]; if sum > n / 25 { return Double(max(v, 1)) } }
            return 255
        }
        let light = top.max()!
        let gain = top.map { max(1, min(1.7, 240 / light) * min(1.3, light / $0)) }
        for i in stride(from: 0, to: px.count, by: 4) where !empty(i) {
            for c in 0..<3 { px[i + c] = UInt8(min(255, Double(px[i + c]) * gain[c])) }
        }
        return px.withUnsafeMutableBytes { p in
            CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)?.makeImage()
        } ?? image
    }

    // Отпечаток формы и рисунка: 768 чисел, длина приведена к единице.
    static func shape(_ image: CGImage) -> [Float]? {
        let request = VNGenerateImageFeaturePrintRequest()
        request.imageCropAndScaleOption = .scaleFit
        guard (try? VNImageRequestHandler(cgImage: image).perform([request])) != nil, let r = request.results?.first, r.elementType == .float else { return nil }
        return unit(r.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) })
    }

    // Отпечаток цвета: доли оттенков без белого фона. Разводит расцветки одной модели.
    static func color(_ image: CGImage) -> [Float] {
        let (px, w, h) = pixels(image)
        var hist = [Float](repeating: 0, count: 64 * 3)
        for y in stride(from: 0, to: h, by: 3) {
            for x in stride(from: 0, to: w, by: 3) {
                let i = (y * w + x) * 4
                let r = Float(px[i]) / 255, g = Float(px[i + 1]) / 255, b = Float(px[i + 2]) / 255
                if min(r, g, b) > 0.97 { continue }
                let hi = max(r, g, b), lo = min(r, g, b), d = hi - lo
                let s = hi > 0 ? d / hi : 0
                if s < 0.14 || hi < 0.12 { hist[min(15, Int(hi * 16))] += 1; continue } // серые: 16 ступеней яркости
                var hue = hi == r ? (g - b) / d : hi == g ? 2 + (b - r) / d : 4 + (r - g) / d
                if hue < 0 { hue += 6 }
                hist[16 + min(23, Int(hue * 4)) * 4 + (s > 0.5 ? 2 : 0) + (hi > 0.55 ? 1 : 0)] += 1
            }
        }
        // Соседние ступени подмешиваем: свет на фото всегда немного другой.
        var soft = hist
        for i in 0..<16 { soft[i] += 0.5 * ((i > 0 ? hist[i - 1] : 0) + (i < 15 ? hist[i + 1] : 0)) }
        for hue in 0..<24 { for c in 0..<4 { soft[16 + hue * 4 + c] += 0.5 * (hist[16 + (hue + 1) % 24 * 4 + c] + hist[16 + (hue + 23) % 24 * 4 + c]) + 0.3 * hist[16 + hue * 4 + (c ^ 1)] } }
        return unit(soft.map { $0.squareRoot() })
    }

    static func unit(_ v: [Float]) -> [Float] {
        let n = v.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return n > 0 ? v.map { $0 / n } : v
    }

    // Надписи на фото: на бирке, коробке или скриншоте часто виден артикул.
    static func text(_ image: CGImage) -> [String] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        guard (try? VNImageRequestHandler(cgImage: image).perform([request])) != nil else { return [] }
        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    }
}
