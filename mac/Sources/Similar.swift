import CoreGraphics
import Foundation

// Отпечатки фото каталога и сравнение с присланным снимком.
struct Print: Codable {
    let shape, level, color, colorLevel: [Float]

    init?(_ image: CGImage) {
        guard let base = Images.place(Images.cutout(image) ?? image) else { return nil }
        let even = Images.level(base)
        guard let a = Images.shape(base), let b = Images.shape(even) else { return nil }
        (shape, level, color, colorLevel) = (a, b, Images.color(base), Images.color(even))
    }

    // На диске — сплошные числа: открывается мгновенно.
    private static let count = 768 * 2 + 192 * 2
    init(from decoder: Decoder) throws {
        let all = try decoder.singleValueContainer().decode(Data.self).withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        guard all.count == Print.count else { throw Failure("старый формат отпечатков") }
        shape = Array(all[0..<768]); level = Array(all[768..<1536]); color = Array(all[1536..<1728]); colorLevel = Array(all[1728...])
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode((shape + level + color + colorLevel).withUnsafeBytes { Data($0) })
    }
}

final class Similar {
    private let photos: URL, file: URL
    private var prints: [String: Print] = [:]
    private let lock = NSLock()

    init(photos: URL, file: URL) {
        self.photos = photos
        self.file = file
        if let d = try? Data(contentsOf: file), let p = try? PropertyListDecoder().decode([String: Print].self, from: d) { prints = p }
    }

    // Считает недостающие отпечатки, не мешая работе: в два потока и с низким приоритетом.
    func fill() {
        let all = ((try? FileManager.default.contentsOfDirectory(atPath: photos.path)) ?? []).filter { !$0.hasPrefix(".") }
        lock.lock(); let todo = all.filter { prints[$0] == nil }; lock.unlock()
        if todo.isEmpty { return }
        DispatchQueue.concurrentPerform(iterations: 2) { part in
            for i in stride(from: part, to: todo.count, by: 2) { autoreleasepool { add(todo[i]) } }
        }
        save()
    }

    func add(_ name: String) {
        guard let d = try? Data(contentsOf: photos.appendingPathComponent(name)), let image = Images.load(d), let p = Print(image) else { return }
        lock.lock(); prints[name] = p; lock.unlock()
    }

    func save() {
        lock.lock(); let copy = prints; lock.unlock()
        let e = PropertyListEncoder()
        e.outputFormat = .binary
        try? e.encode(copy).write(to: file, options: .atomic)
    }

    // Сходство снимка с каждым фото каталога. Веса подобраны на фото поставщиков:
    // на белом фоне цвету можно верить, на снимке с рук — почти нет.
    func scores(_ image: CGImage) -> [String: Double] {
        let (px, w, h) = Images.pixels(image)
        let corners = [0, w - 1, (h - 1) * w, h * w - 1].map { $0 * 4 }
        let studio = corners.filter { min(px[$0], px[$0 + 1], px[$0 + 2]) > 225 }.count >= 3
        let cut = Images.cutout(image) ?? image
        guard let base = Images.place(cut) else { return [:] }
        let even = Images.level(base)
        let color = Images.color(studio ? base : even)
        let turns: [Double] = studio ? [0] : [0, -0.2, 0.2]
        let views = turns.flatMap { t in [false, true].compactMap { f in
            Images.place(cut, turn: t, flip: f).flatMap { Images.shape(studio ? $0 : Images.level($0)) }
        } }
        let weight: Float = studio ? 0.55 : 0.25
        lock.lock(); let all = prints; lock.unlock()
        return all.mapValues { p in
            let shape = views.map { dot($0, studio ? p.shape : p.level) }.max() ?? 0
            return Double((1 - weight) * shape + weight * dot(color, studio ? p.color : p.colorLevel))
        }
    }

    private func dot(_ a: [Float], _ b: [Float]) -> Float {
        var r: Float = 0
        for i in 0..<min(a.count, b.count) { r += a[i] * b[i] }
        return r
    }
}
