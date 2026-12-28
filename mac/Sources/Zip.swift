import Compression
import Foundation

// Чтение .xlsx с диска: распаковываем только нужные части, остальное не трогаем.
final class ZipFile {
    private struct Entry { let method, packed, size, offset: Int }
    private let data: Data
    private var entries: [String: Entry] = [:]

    init(_ url: URL) throws {
        data = try Data(contentsOf: url, options: .alwaysMapped)
        let bad = Failure("файл таблицы повреждён")
        guard data.count > 22, let end = stride(from: data.count - 22, through: max(0, data.count - 65_557), by: -1).first(where: { u32($0) == 0x0605_4b50 }) else { throw bad }
        var at = u32(end + 16)
        for _ in 0..<u16(end + 10) {
            guard at + 46 <= data.count, u32(at) == 0x0201_4b50 else { throw bad }
            let n = u16(at + 28)
            guard at + 46 + n <= data.count else { throw bad }
            entries[String(decoding: data[(at + 46)..<(at + 46 + n)], as: UTF8.self)] = Entry(method: u16(at + 10), packed: u32(at + 20), size: u32(at + 24), offset: u32(at + 42))
            at += 46 + n + u16(at + 30) + u16(at + 32)
        }
    }

    func read(_ name: String, max: Int) throws -> Data? {
        guard let e = entries[name] else { return nil }
        guard e.size <= max else { throw Failure("слишком большой файл внутри таблицы: \(name)") }
        guard e.offset + 30 <= data.count else { return nil }
        let start = e.offset + 30 + u16(e.offset + 26) + u16(e.offset + 28)
        guard start + e.packed <= data.count else { return nil }
        let packed = data.subdata(in: start..<(start + e.packed))
        if e.method == 0 || e.size == 0 { return packed }
        guard e.method == 8 else { return nil }
        var out = Data(count: e.size)
        let n = out.withUnsafeMutableBytes { o in packed.withUnsafeBytes { p in
            compression_decode_buffer(o.bindMemory(to: UInt8.self).baseAddress!, e.size, p.bindMemory(to: UInt8.self).baseAddress!, e.packed, nil, COMPRESSION_ZLIB)
        } }
        return n == e.size ? out : nil
    }

    private func u16(_ i: Int) -> Int { Int(data[i]) | Int(data[i + 1]) << 8 }
    private func u32(_ i: Int) -> Int { u16(i) | u16(i + 2) << 16 }
}

struct Failure: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}
