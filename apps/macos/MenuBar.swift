import AppKit

@main
@MainActor
final class MenuBar: NSObject, NSApplicationDelegate {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let delegate = MenuBar()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    let base = URL(string: "http://127.0.0.1:18740")!
    let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    let menu = NSMenu()
    let health = NSMenuItem(title: "Проверка сервера…", action: nil, keyEquivalent: "")
    let caption = NSMenuItem(title: "Показывать название", action: #selector(toggleCaption), keyEquivalent: "")
    let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    var preference: URL { root.appendingPathComponent(".local/menu-caption") }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let icon = NSImage(contentsOf: root.appendingPathComponent("frontend/public/app/dish.svg"))
            ?? NSImage(systemSymbolName: "antenna.radiowaves.left.and.right", accessibilityDescription: "OpenBrand")
        icon?.size = NSSize(width: 19, height: 19)
        icon?.isTemplate = true
        status.button?.image = icon
        status.button?.imagePosition = .imageLeading
        status.button?.setAccessibilityLabel("OpenBrand")
        updateCaption()
        menu.autoenablesItems = false
        health.isEnabled = false
        menu.addItem(health)
        menu.addItem(.separator())
        add("Открыть OpenBrand", "square.grid.2x2", #selector(openProjects))
        add("Создать проект…", "plus.square", #selector(createProject))
        menu.addItem(.separator())
        add("Скопировать адрес", "link", #selector(copyAddress))
        menu.addItem(.separator())
        caption.target = self
        menu.addItem(caption)
        add("Скрыть значок до запуска", "xmark.circle", #selector(quit))
        status.menu = menu
        refresh()
        let timer = Timer(timeInterval: 30, target: self, selector: #selector(refresh), userInfo: nil, repeats: true)
        timer.tolerance = 5
        RunLoop.main.add(timer, forMode: .common)
    }

    func add(_ title: String, _ symbol: String, _ action: Selector) {
        let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
        item.target = self
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
    }

    func updateCaption() {
        let visible = FileManager.default.fileExists(atPath: preference.path)
        caption.state = visible ? .on : .off
        status.button?.title = visible ? " OpenBrand" : ""
    }

    @objc func toggleCaption() {
        if caption.state == .on {
            try? FileManager.default.removeItem(at: preference)
        } else {
            try? Data().write(to: preference, options: .atomic)
        }
        updateCaption()
    }

    @objc func refresh() {
        Task {
            let request = URLRequest(url: base.appendingPathComponent("api/v1/health"),
                                     cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
            let message: String
            do {
                let (data, _) = try await URLSession.shared.data(for: request)
                let result = try JSONSerialization.jsonObject(with: data) as? [String: Any]
                message = result?["db"] as? String == "ok" && result?["scheduler"] as? String == "ok"
                    ? "Сервер и планировщик работают" : "Проверьте состояние сервера"
            } catch {
                message = "Сервер недоступен"
            }
            health.title = message
            status.button?.toolTip = "OpenBrand · " + message
        }
    }

    @objc func openProjects() { NSWorkspace.shared.open(base.appendingPathComponent("projects")) }
    @objc func createProject() { NSWorkspace.shared.open(base.appendingPathComponent("objects")) }
    @objc func copyAddress() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(base.appendingPathComponent("projects").absoluteString, forType: .string)
    }
    @objc func quit() {
        let remove = Process()
        remove.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        remove.arguments = ["remove", "local.openbrand.menubar"]
        do { try remove.run() } catch { NSApp.terminate(nil) }
    }
}
