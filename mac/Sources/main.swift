import AppKit
import WebKit

// Окно «Наличие». Страница та же, что на сайте, но работает без сервера:
// адреса app://sklad/… обслуживает само приложение.
final class App: NSObject, NSApplicationDelegate, WKURLSchemeHandler, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private var window: NSWindow!
    private var web: WKWebView!
    private var engine: Engine!
    private var live = Set<ObjectIdentifier>() // запросы страницы, которые ещё ждут ответа
    private let site = Bundle.main.resourceURL!.appendingPathComponent("web")

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.mainMenu = menu()
        do {
            engine = try Engine(folder: try folder(), code: Bundle.main.resourceURL!.appendingPathComponent("engine.js"))
        } catch {
            let a = NSAlert()
            a.messageText = "Не получилось запустить «Наличие»"
            a.informativeText = error.localizedDescription
            a.runModal()
            return NSApp.terminate(nil)
        }
        engine.onChange = { [weak self] in self?.web.evaluateJavaScript("dispatchEvent(new Event('sklad:changed'))") }

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "app")
        config.userContentController.add(self, name: "copy")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "image")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "phone")
        config.userContentController.addUserScript(WKUserScript(source: "Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{webkit.messageHandlers.copy.postMessage(String(t))}}})", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.underPageBackgroundColor = .white
        if CommandLine.arguments.contains("--inspect") { web.isInspectable = true }

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Наличие"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .aqua)
        window.backgroundColor = .white
        window.minSize = NSSize(width: 420, height: 560)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("main")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.load(URLRequest(url: URL(string: "app://sklad/")!))

        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.engine.tick() }
        Timer.scheduledTimer(withTimeInterval: 15 * 60, repeats: true) { _ in self.engine.tick() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // Данные живут в «Библиотеке», отдельно от приложения. При первом запуске
    // берём вложенный каталог, если приложение собрано вместе с ним.
    private func folder() throws -> URL {
        let fm = FileManager.default
        if let i = CommandLine.arguments.firstIndex(of: "--data"), i + 1 < CommandLine.arguments.count { return URL(fileURLWithPath: CommandLine.arguments[i + 1]) }
        let dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("ru.search-app.sklad")
        let seed = Bundle.main.resourceURL!.appendingPathComponent("seed")
        if !fm.fileExists(atPath: dir.path), fm.fileExists(atPath: seed.path) { try fm.copyItem(at: seed, to: dir) }
        return dir
    }

    // --- Запросы страницы
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live.insert(id)
        let url = task.request.url!
        let send = { (status: Int, type: String, body: Data) in
            DispatchQueue.main.async {
                guard self.live.remove(id) != nil else { return }
                let cache = url.path.hasPrefix("/photos/") ? "max-age=31536000, immutable" : "no-cache"
                task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": String(body.count), "Cache-Control": cache])!)
                task.didReceive(body)
                task.didFinish()
            }
        }
        let api = "/api/sklad"
        if url.path.hasPrefix(api) {
            let json = { (status: Int, text: String) in send(status, "application/json; charset=utf-8", Data(text.utf8)) }
            let raw = String(url.path(percentEncoded: true).dropFirst(api.count))
            let body = task.request.httpBody ?? Data()
            if raw == "/photo" {
                let image = ((try? JSONSerialization.jsonObject(with: body)) as? [String: String])?["image"].flatMap { Data(base64Encoded: $0) }
                return engine.photo(image ?? Data(), json)
            }
            return engine.handle(task.request.httpMethod ?? "GET", raw, String(decoding: body, as: UTF8.self), json)
        }
        let file = url.path.hasPrefix("/photos/") ? engine.photos.appendingPathComponent(url.lastPathComponent)
            : url.path == "/" ? site.appendingPathComponent("sklad.html") : site.appendingPathComponent(url.path)
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "woff2": "font/woff2", "webp": "image/webp", "jpg": "image/jpeg"]
        DispatchQueue.global(qos: .userInitiated).async {
            if !url.path.contains(".."), let type = types[file.pathExtension], let d = try? Data(contentsOf: file) { send(200, type, d) } else { send(404, "text/plain", Data()) }
        }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { live.remove(ObjectIdentifier(task)) }

    // --- Ссылки наружу открываются в обычном браузере
    func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        outside(action.request.url)
        return nil
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.request.url?.scheme == "app" || action.targetFrame == nil { return decisionHandler(.allow) }
        outside(action.request.url)
        decisionHandler(.cancel)
    }
    private func outside(_ url: URL?) { if let url, url.scheme == "https" || url.scheme == "http" { NSWorkspace.shared.open(url) } }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let text = m.body as? String else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    // Карточка для истории: сохранить, скопировать или отправить по AirDrop. Ответ false — человек передумал.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        if m.name == "phone" { return phone(airdrop: m.body as? String == "airdrop", replyHandler) }
        guard let b = m.body as? [String: String], let name = b["name"], let png = b["data"].flatMap({ Data(base64Encoded: $0) }) else { return replyHandler(nil, "картинка не собралась") }
        switch b["action"] {
        case "copy":
            NSPasteboard.general.clearContents()
            replyHandler(NSPasteboard.general.setData(png, forType: .png), nil)
        case "save":
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.png]
            panel.nameFieldStringValue = name
            panel.beginSheetModal(for: window) {
                guard $0 == .OK, let to = panel.url else { return replyHandler(false, nil) }
                do { try png.write(to: to, options: .atomic); replyHandler(true, nil) } catch { replyHandler(nil, error.localizedDescription) }
            }
        case "airdrop":
            let file = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
            guard (try? png.write(to: file, options: .atomic)) != nil, let drop = NSSharingService(named: .sendViaAirDrop), drop.canPerform(withItems: [file]) else { return replyHandler(nil, "AirDrop сейчас недоступен, сохрани картинку") }
            drop.perform(withItems: [file])
            replyHandler(true, nil)
        default: replyHandler(nil, "неизвестное действие")
        }
    }

    // Весь каталог одним файлом для айфона: данные и только те фото, на которые они ссылаются.
    private func phone(airdrop: Bool, _ reply: @escaping (Any?, String?) -> Void) {
        let engine = self.engine!
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try engine.pack() }
            DispatchQueue.main.async {
                guard case .success(let file) = result else { return reply(nil, "файл не собрался") }
                if airdrop {
                    guard let drop = NSSharingService(named: .sendViaAirDrop), drop.canPerform(withItems: [file]) else { return reply(nil, "AirDrop сейчас недоступен, сохрани файл") }
                    drop.perform(withItems: [file])
                    return reply(true, nil)
                }
                let panel = NSSavePanel()
                panel.allowedContentTypes = [.zip]
                panel.nameFieldStringValue = file.lastPathComponent
                panel.beginSheetModal(for: self.window) {
                    guard $0 == .OK, let to = panel.url else { return reply(false, nil) }
                    do { try Data(contentsOf: file).write(to: to, options: .atomic); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
                }
            }
        }
    }

    // --- Меню
    @objc private func refresh() { engine.tick(all: true) }
    private func menu() -> NSMenu {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let top = NSMenuItem()
            top.submenu = m
            bar.addItem(top)
        }
        func item(_ t: String, _ a: Selector, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k)
            i.keyEquivalentModifierMask = mods
            return i
        }
        add("Наличие", [
            item("О программе", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
            item("Скрыть", #selector(NSApplication.hide(_:)), "h"), item("Завершить", #selector(NSApplication.terminate(_:)), "q"),
        ])
        let update = item("Обновить таблицы", #selector(refresh), "r")
        update.target = self
        add("Каталог", [update])
        add("Правка", [
            item("Отменить", Selector(("undo:")), "z"), item("Повторить", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            item("Вырезать", #selector(NSText.cut(_:)), "x"), item("Скопировать", #selector(NSText.copy(_:)), "c"),
            item("Вставить", #selector(NSText.paste(_:)), "v"), item("Выбрать все", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("Окно", [
            item("Свернуть", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Во весь экран", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
            item("Закрыть", #selector(NSWindow.performClose(_:)), "w"),
        ])
        return bar
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
