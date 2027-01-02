import CryptoKit
import Foundation
import JavaScriptCore

// Движок — общий с сайтом TypeScript (build/engine.js) внутри JavaScriptCore.
// Здесь то, чего у него нет: сеть, файлы, распаковка, фото.
final class Engine {
    let photos: URL
    let similar: Similar
    var onChange: () -> Void = {}
    private let store: URL
    private let queue = DispatchQueue(label: "engine", qos: .userInitiated)
    private let work = DispatchQueue(label: "engine.work", qos: .utility, attributes: .concurrent)
    private var js: JSContext!
    private var books: [Int: (zip: ZipFile, file: URL)] = [:] // только на queue
    private var nextBook = 1
    private let direct = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    private let session = URLSession(configuration: .ephemeral)

    init(folder: URL, code: URL) throws {
        store = folder.appendingPathComponent("data.json")
        photos = folder.appendingPathComponent("photos")
        try FileManager.default.createDirectory(at: photos, withIntermediateDirectories: true)
        similar = Similar(photos: photos, file: folder.appendingPathComponent("prints.plist"))
        let source = try String(contentsOf: code, encoding: .utf8)
        var failed: String?
        queue.sync {
            js = JSContext()
            js.exceptionHandler = { _, e in failed = e?.toString(); NSLog("engine: %@", e?.toString() ?? "") }
            install()
            js.evaluateScript(source)
        }
        if let failed { throw Failure(failed) }
        work.async { [similar] in similar.fill() }
    }

    func tick(all: Bool = false) { queue.async { self.js.objectForKeyedSubscript("tick").call(withArguments: [all]) } }

    func handle(_ method: String, _ path: String, _ body: String, _ done: @escaping (Int, String) -> Void) {
        queue.async {
            let ok: @convention(block) (JSValue) -> Void = { done(Int($0.forProperty("status").toInt32()), $0.forProperty("body").toString()) }
            let fail: @convention(block) (JSValue) -> Void = { _ in done(500, #"{"error":"внутренняя ошибка"}"#) }
            self.js.objectForKeyedSubscript("handle").call(withArguments: [method, path, body])
                .invokeMethod("then", withArguments: [JSValue(object: ok, in: self.js)!, JSValue(object: fail, in: self.js)!])
        }
    }

    // Снимок: сходство с фото каталога + надписи, дальше решает движок.
    func photo(_ image: Data, _ done: @escaping (Int, String) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            guard let cg = Images.load(image) else { return done(400, #"{"error":"это не похоже на фото"}"#) }
            var texts: [String] = []
            var scores: [String: Double] = [:]
            DispatchQueue.concurrentPerform(iterations: 2) { $0 == 0 ? (texts = Images.text(cg)) : (scores = self.similar.scores(cg)) }
            let body = try! JSONSerialization.data(withJSONObject: ["scores": scores, "texts": texts])
            self.handle("POST", "/photo", String(decoding: body, as: UTF8.self), done)
        }
    }

    // «Наличие.zip» для айфона. Без сжатия: фото уже сжаты, а телефону так быстрее читать.
    func pack() throws -> URL {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent("phone")
        try? fm.removeItem(at: root)
        let dir = root.appendingPathComponent("photos")
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let data = try Data(contentsOf: store)
        try data.write(to: root.appendingPathComponent("data.json"))
        let products = ((try JSONSerialization.jsonObject(with: data)) as? [String: Any])?["products"] as? [String: [String: Any]] ?? [:]
        for name in Set(products.values.compactMap { ($0["photo"] as? String)?.split(separator: "/").last.map(String.init) }) {
            try? fm.copyItem(at: photos.appendingPathComponent(name), to: dir.appendingPathComponent(name))
        }
        let zip = Process()
        zip.executableURL = URL(fileURLWithPath: "/usr/bin/zip")
        zip.currentDirectoryURL = root
        zip.arguments = ["-0", "-q", "-r", "-X", "-D", "Наличие.zip", "data.json", "photos"]
        try zip.run()
        zip.waitUntilExit()
        guard zip.terminationStatus == 0 else { throw Failure("zip") }
        return root.appendingPathComponent("Наличие.zip")
    }

    private func install() {
        let host = JSValue(newObjectIn: js)!
        func add(_ name: String, _ f: Any) { host.setObject(f, forKeyedSubscript: name as NSString) }
        add("load", { [store] in (try? String(contentsOf: store, encoding: .utf8)) ?? "" } as @convention(block) () -> String)
        add("save", { [store] text in do { try text.write(to: store, atomically: true, encoding: .utf8) } catch { NSLog("save: %@", "\(error)") } } as @convention(block) (String) -> Void)
        add("sha1", { Insecure.SHA1.hash(data: Data($0.utf8)).map { String(format: "%02x", $0) }.joined() } as @convention(block) (String) -> String)
        add("changed", { [weak self] in DispatchQueue.main.async { self?.onChange() } } as @convention(block) () -> Void)
        add("sleep", { [unowned self] ms in promise { Thread.sleep(forTimeInterval: ms / 1000); return NSNull() } } as @convention(block) (Double) -> JSValue)
        add("http", { [unowned self] url, ms in promise {
            let (d, r) = self.get(url, ms / 1000, self.session)
            return ["status": r?.statusCode ?? 0, "url": r?.url?.absoluteString ?? "", "text": String(decoding: d ?? Data(), as: UTF8.self)]
        } } as @convention(block) (String, Double) -> JSValue)
        add("openBook", { [unowned self] url in promise {
            let (file, r) = self.download(url)
            guard let file, r?.statusCode == 200, r?.url?.host != "accounts.google.com" else {
                if let file { try? FileManager.default.removeItem(at: file) }
                return ["status": r?.statusCode ?? 0, "url": r?.url?.absoluteString ?? "", "id": 0]
            }
            do {
                if ((try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) > 200 * 1024 * 1024 { throw Failure("таблица больше 200 МБ") }
                let zip = try ZipFile(file)
                let id = self.queue.sync { () -> Int in let id = self.nextBook; self.nextBook += 1; self.books[id] = (zip, file); return id }
                return ["status": 200, "url": url, "id": id]
            } catch { try? FileManager.default.removeItem(at: file); throw error }
        } } as @convention(block) (String) -> JSValue)
        add("closeBook", { [unowned self] id in if let b = books.removeValue(forKey: id) { try? FileManager.default.removeItem(at: b.file) } } as @convention(block) (Int) -> Void)
        add("bookText", { [unowned self] id, name in
            let zip = books[id]?.zip
            return promise { String(decoding: try zip?.read(name, max: 60 * 1024 * 1024) ?? Data(), as: UTF8.self) }
        } as @convention(block) (Int, String) -> JSValue)
        add("bookPhoto", { [unowned self] id, name, known in
            let zip = books[id]?.zip
            return promise { self.keep((try? zip?.read(name, max: 30 * 1024 * 1024)) ?? nil, known) } // битое фото не мешает загрузке стока
        } as @convention(block) (Int, String, Int) -> JSValue)
        add("webPhoto", { [unowned self] url, known, follow in promise {
            let (d, r) = self.get(url, 20, follow ? self.session : self.direct)
            return self.keep(r?.statusCode == 200 ? d : nil, known)
        } } as @convention(block) (String, Int, Bool) -> JSValue)
        js.setObject(host, forKeyedSubscript: "host" as NSString)
    }

    // Долгая работа — на фоне, ответ — обратно в очередь движка.
    private func promise(_ job: @escaping () throws -> Any) -> JSValue {
        JSValue(newPromiseIn: js) { [unowned self] resolve, reject in
            work.async {
                let result = Result { try autoreleasepool { try job() } }
                self.queue.async {
                    switch result {
                    case .success(let v): resolve?.call(withArguments: [v])
                    case .failure(let e): reject?.call(withArguments: [JSValue(newErrorFromMessage: e.localizedDescription, in: self.js)!])
                    }
                }
            }
        }
    }

    // Сохраняет фото, если оно крупнее имеющегося.
    private func keep(_ data: Data?, _ known: Int) -> Any {
        guard let data, data.count < 30 * 1024 * 1024, let made = Images.catalog(data), made.width > known else { return NSNull() }
        let name = Insecure.SHA1.hash(data: made.jpeg).prefix(10).map { String(format: "%02x", $0) }.joined() + ".jpg"
        guard (try? made.jpeg.write(to: photos.appendingPathComponent(name), options: .atomic)) != nil else { return NSNull() }
        similar.add(name)
        return ["photo": "/photos/\(name)", "width": made.width]
    }

    private func get(_ url: String, _ timeout: Double, _ s: URLSession) -> (Data?, HTTPURLResponse?) {
        guard let u = URL(string: url), u.scheme == "https" else { return (nil, nil) }
        var out: (Data?, HTTPURLResponse?) = (nil, nil)
        let wait = DispatchSemaphore(value: 0)
        s.dataTask(with: URLRequest(url: u, timeoutInterval: timeout)) { d, r, _ in out = (d, r as? HTTPURLResponse); wait.signal() }.resume()
        wait.wait()
        return out
    }

    private func download(_ url: String) -> (URL?, HTTPURLResponse?) {
        guard let u = URL(string: url), u.scheme == "https" else { return (nil, nil) }
        var out: (URL?, HTTPURLResponse?) = (nil, nil)
        let wait = DispatchSemaphore(value: 0)
        session.downloadTask(with: URLRequest(url: u, timeoutInterval: 120)) { f, r, _ in
            if let f {
                let to = FileManager.default.temporaryDirectory.appendingPathComponent("sheet-\(UUID().uuidString).xlsx")
                if (try? FileManager.default.moveItem(at: f, to: to)) != nil { out.0 = to }
            }
            out.1 = r as? HTTPURLResponse
            wait.signal()
        }.resume()
        wait.wait()
        return out
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
