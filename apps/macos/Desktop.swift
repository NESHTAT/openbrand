import AppKit

@main @MainActor
final class Desktop: NSObject, NSApplicationDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = Desktop()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    let data = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/OpenBrand")
    let base = URL(string: "http://127.0.0.1:18740")!
    let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    let server = Process()
    let progress = NSAlert()
    var ready = false
    var stopping = false
    var credentials: URL { data.appendingPathComponent("Вход.txt") }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let resources = Bundle.main.resourceURL!
        let icon = NSImage(contentsOf: resources.appendingPathComponent("frontend/dist/app/dish.svg"))
        icon?.size = NSSize(width: 19, height: 19)
        icon?.isTemplate = true
        status.button?.image = icon
        status.button?.title = " OpenBrand"
        let menu = NSMenu()
        for (title, action) in [("Открыть OpenBrand", #selector(openProjects)),
                                ("Данные первого входа", #selector(showLogin)),
                                ("Папка данных", #selector(showData)),
                                ("Завершить OpenBrand", #selector(quit))] {
            menu.addItem(withTitle: title, action: action, keyEquivalent: "").target = self
        }
        status.menu = menu
        let first = !FileManager.default.fileExists(atPath: credentials.path)
        progress.messageText = first ? "Готовим OpenBrand" : "Запускаем OpenBrand"
        progress.informativeText = "Запускаем локальную базу данных. После запуска откроется браузер."
        let spinner = NSProgressIndicator(frame: NSRect(x: 0, y: 0, width: 280, height: 12))
        spinner.isIndeterminate = true
        spinner.startAnimation(nil)
        progress.accessoryView = spinner
        progress.addButton(withTitle: "Отменить").target = self
        progress.buttons[0].action = #selector(quit)
        progress.layout()
        progress.window.center()
        NSApp.activate(ignoringOtherApps: true)
        progress.window.makeKeyAndOrderFront(nil)
        do {
            try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true,
                                                   attributes: [.posixPermissions: 0o700])
            let log = data.appendingPathComponent("startup.log")
            FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600])
            let output = try FileHandle(forWritingTo: log)
            server.standardError = output
            server.standardOutput = output
            server.currentDirectoryURL = resources
            server.executableURL = resources.appendingPathComponent("runtime/bin/python3.12")
            server.arguments = ["-I", "-B", "-c",
                "import runpy,sys,os;sys.path.insert(0,os.getcwd());runpy.run_path('native.py',run_name='__main__')"]
            server.environment = ["OPENBRAND_DATA_DIR":data.path, "HOME":NSHomeDirectory(),
                                  "PATH":"/usr/bin:/bin", "LANG":"en_US.UTF-8"]
            server.terminationHandler = { process in
                let code = process.terminationStatus
                Task { @MainActor in
                    if self.stopping { NSApp.reply(toApplicationShouldTerminate: true) }
                    else { self.failed(code == 78 ? "Порт 18740 занят. Закройте другую копию OpenBrand или локальный просмотр сайта и повторите запуск." : "Локальный сервер остановился. Подробности в файле startup.log.") }
                }
            }
            try server.run()
        } catch {
            failed("Не удалось запустить приложение. Перенесите OpenBrand в «Программы» и повторите запуск.")
            return
        }
        Task {
            for _ in 0..<120 {
                try? await Task.sleep(nanoseconds: 500_000_000)
                guard server.isRunning && !stopping else { return }
                guard (try? String(contentsOf: data.appendingPathComponent("desktop.pid"), encoding: .utf8))
                    == String(server.processIdentifier) else { continue }
                let request = URLRequest(url: base.appendingPathComponent("api/v1/health"),
                                         cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
                if let (bytes, _) = try? await URLSession.shared.data(for: request),
                   let result = try? JSONSerialization.jsonObject(with: bytes) as? [String:Any],
                   result["mode"] as? String == "native", result["db"] as? String == "ok",
                   server.isRunning && !stopping {
                    ready = true
                    progress.window.orderOut(nil)
                    openProjects()
                    if first {
                        let welcome = NSAlert()
                        welcome.messageText = "OpenBrand готов к работе"
                        welcome.informativeText = "В браузере открыта страница входа. Для первого входа откройте файл с логином и паролем. Позже он будет доступен в меню OpenBrand в верхней строке Mac.\n\nПосле входа смените пароль в профиле."
                        welcome.addButton(withTitle: "Открыть данные входа")
                        welcome.addButton(withTitle: "Позже")
                        NSApp.activate(ignoringOtherApps: true)
                        if welcome.runModal() == .alertFirstButtonReturn { showLogin() }
                    }
                    return
                }
            }
            failed("Сервер не ответил вовремя. Проверьте файл startup.log в папке данных.")
        }
    }

    func failed(_ message: String) {
        progress.window.orderOut(nil)
        let alert = NSAlert()
        alert.messageText = "OpenBrand недоступен"
        alert.informativeText = message
        alert.addButton(withTitle: "Закрыть")
        alert.addButton(withTitle: "Папка данных")
        if alert.runModal() == .alertSecondButtonReturn { showData() }
        quit()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openProjects()
        return true
    }
    @objc func openProjects() {
        if ready { NSWorkspace.shared.open(base.appendingPathComponent("projects")) }
        else { progress.window.makeKeyAndOrderFront(nil) }
    }
    @objc func showLogin() {
        guard ready else { return }
        if FileManager.default.fileExists(atPath: credentials.path) {
            NSWorkspace.shared.open(credentials)
        } else {
            let alert = NSAlert()
            alert.messageText = "Файл первого входа не найден"
            alert.informativeText = "Войдите с вашим текущим паролем или воспользуйтесь восстановлением на странице входа."
            alert.runModal()
        }
    }
    @objc func showData() { NSWorkspace.shared.open(data) }
    @objc func quit() { NSApp.terminate(nil) }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard server.isRunning else { return .terminateNow }
        stopping = true
        status.button?.title = " Завершение…"
        server.terminate()
        return .terminateLater
    }
}
