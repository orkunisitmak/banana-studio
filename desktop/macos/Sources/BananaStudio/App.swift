import AppKit
import WebKit
import Sparkle

@main
final class BananaStudioApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    private let workspace = WorkspaceProcess()
    private var window: NSWindow!
    private var webView: WKWebView!
    private var updater: SPUStandardUpdaterController?
    private var origin: URL?
    private var confirmation: WorkspaceConfirmation?
    private var recovery = WorkspaceRecovery()
    private let placement = WindowPlacementStore(url: WorkspaceProcess.dataDirectory.appendingPathComponent("window-placement.json"))
    private var normalWindowFrame: NSRect?
    private var fullscreenTransition = false
    private var downloads: [WKDownload: PendingDownload] = [:]

    static func main() {
        if CommandLine.arguments.contains("--raster-codec") { exit(RasterCodec.run()) }
        let app = NSApplication.shared, delegate = BananaStudioApp()
        app.setActivationPolicy(.regular); app.delegate = delegate; app.run()
        withExtendedLifetime(delegate) {}
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.appearance = NSAppearance(named: .darkAqua)
        let config = WKWebViewConfiguration(); config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self, name: "bananaNative")
        webView = WKWebView(frame: .zero, configuration: config); webView.navigationDelegate = self; webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        webView.underPageBackgroundColor = StudioStyle.background
        window.title = "Banana Studio"; window.contentView = WorkspaceStatusView(state: .opening); window.center()
        fitWindow(placement.load() ?? window.frame)
        normalWindowFrame = window.frame; window.delegate = self
        makeMenu(); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        workspace.ready = { [weak self] url, token in
            guard let self else { return }; self.origin = url
            var request = URLRequest(url: url.appendingPathComponent("local/bootstrap")); request.setValue(token, forHTTPHeaderField: "X-Banana-Bootstrap")
            self.window.contentView = self.webView
            self.webView.load(request)
        }
        workspace.failed = { [weak self] in self?.showFailure() }
        workspace.keysUnreadable = { [weak self] in self?.showUnreadableKeys() }
        do { try workspace.start() } catch { workspace.stop(); showFailure() }
        if Bundle.main.object(forInfoDictionaryKey: "SUPublicEDKey") as? String != nil, Bundle.main.object(forInfoDictionaryKey: "BananaDevelopmentBuild") as? Bool != true {
            updater = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)
        }
    }
    func makeMenu() {
        let menu = NSMenu(), app = NSMenu(), file = NSMenu(), edit = NSMenu(), windowMenu = NSMenu()
        let appItem = menu.addItem(withTitle: "Banana Studio", action: nil, keyEquivalent: ""); appItem.submenu = app
        app.addItem(withTitle: "About Banana Studio", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(withTitle: "Provider API Keys…", action: #selector(showKeys), keyEquivalent: ",").target = self
        app.addItem(withTitle: "Check for Updates…", action: #selector(checkUpdates), keyEquivalent: "").target = self
        app.addItem(.separator()); app.addItem(withTitle: "Quit Banana Studio", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menu.addItem(withTitle: "File", action: nil, keyEquivalent: "").submenu = file
        file.addItem(withTitle: "Open Local Data Folder", action: #selector(openData), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"), ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] { edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key) }
        let redo = NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "z"); redo.keyEquivalentModifierMask = [.command, .shift]; edit.insertItem(redo, at: 1)
        menu.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = windowMenu
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f").keyEquivalentModifierMask = [.control, .command]
        NSApp.mainMenu = menu; NSApp.windowsMenu = windowMenu
    }
    @objc func openData() { NSWorkspace.shared.open(WorkspaceProcess.dataDirectory) }
    @objc func checkUpdates() {
        guard let updater else {
            let alert = NSAlert()
            alert.icon = StudioStyle.badge("arrow.triangle.2.circlepath")
            alert.messageText = "Updates are not configured in this development build."
            alert.runModal()
            return
        }
        updater.checkForUpdates(self)
    }
    @objc func showKeys() {
        let dialog = ProviderKeyDialog(availableSize: window.frame.size) { (try? KeyVault.read($0)) != nil }
        var removed: [ProviderKey] = []
        do {
            defer { for row in dialog.rows { row.field.stringValue = "" } }
            guard dialog.alert.runModal() == .alertFirstButtonReturn else { return }
            for (key, field, remove) in dialog.rows {
                if remove.state == .on {
                    try KeyVault.save(key, value: nil)
                    removed.append(key)
                } else {
                    let value = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !value.isEmpty { try KeyVault.save(key, value: value) }
                }
            }
        } catch {
            let failure = NSAlert()
            failure.alertStyle = .warning
            failure.icon = StudioStyle.badge("exclamationmark.triangle.fill")
            failure.messageText = "The keys could not be saved."
            failure.informativeText = "Unlock your login Keychain and try again. No key value is included in this message."
            failure.runModal()
        }
        // A later key can fail to save after earlier changes went through.
        workspace.refreshKeys(removed: removed)
    }
    private func showUnreadableKeys() {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.icon = StudioStyle.badge("key.fill")
        alert.messageText = "Provider keys could not be read."
        alert.informativeText = "Your gallery works without them, but new generations need a key. Unlock your login Keychain, choose Try Again and allow Banana Studio to use its saved keys."
        alert.addButton(withTitle: "Try Again")
        alert.addButton(withTitle: "Continue Without Keys").keyEquivalent = "\u{1b}"
        alert.beginSheetModal(for: window) { [weak self] response in
            if response == .alertFirstButtonReturn { self?.workspace.refreshKeys() }
        }
    }
    private func showDownloadFailure(_ error: Error, target: URL?) {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.icon = StudioStyle.badge("exclamationmark.triangle.fill")
        alert.messageText = target.map { "“\($0.lastPathComponent)” could not be saved." } ?? "The file could not be saved."
        let earlierFile = target.map { FileManager.default.fileExists(atPath: $0.path) } ?? false
        alert.informativeText = error.localizedDescription + (earlierFile ? " The earlier file with this name is unchanged." : "")
        alert.beginSheetModal(for: window)
    }
    private func disconnectWorkspace() {
        workspace.ready = nil
        workspace.failed = nil
        workspace.keysUnreadable = nil
        origin = nil
        confirmation?.cancel()
    }
    func showFailure() {
        disconnectWorkspace()
        let failure = WorkspaceStatusView(state: .failed)
        window.contentView = failure
        NSAccessibility.post(element: failure, notification: .announcementRequested,
                             userInfo: [.announcement: failure.message, .priority: NSAccessibilityPriorityLevel.high.rawValue])
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        disconnectWorkspace(); saveWindowPlacement(); workspace.stop()
        downloads.values.forEach { $0.discard() }
    }
    private func fitWindow(_ frame: NSRect) {
        let fitted = WindowPlacement.constrain(frame, to: NSScreen.screens.map(\.visibleFrame))
        window.minSize = NSSize(width: min(760, fitted.width), height: min(560, fitted.height))
        window.setFrame(fitted, display: false)
    }
    private func captureNormalWindowFrame() {
        guard !fullscreenTransition, !window.isMiniaturized, !window.isZoomed, !window.styleMask.contains(.fullScreen) else { return }
        normalWindowFrame = window.frame
    }
    private func saveWindowPlacement() {
        captureNormalWindowFrame()
        if let normalWindowFrame { placement.save(normalWindowFrame) }
    }
    func windowDidMove(_ notification: Notification) { captureNormalWindowFrame() }
    func windowDidResize(_ notification: Notification) { captureNormalWindowFrame() }
    func windowWillClose(_ notification: Notification) { disconnectWorkspace(); saveWindowPlacement() }
    func windowWillEnterFullScreen(_ notification: Notification) { captureNormalWindowFrame(); fullscreenTransition = true }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { fullscreenTransition = false; captureNormalWindowFrame() }
    func windowDidExitFullScreen(_ notification: Notification) { fullscreenTransition = false; captureNormalWindowFrame() }
    func applicationDidChangeScreenParameters(_ notification: Notification) {
        guard window != nil, !window.isMiniaturized, !window.isZoomed, !fullscreenTransition, !window.styleMask.contains(.fullScreen) else { return }
        fitWindow(normalWindowFrame ?? window.frame); captureNormalWindowFrame()
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard WorkspaceFrame(message.frameInfo).isTrusted(by: origin), let body = message.body as? [String: String] else { return }
        if body["action"] == "keys" { showKeys() }
        if body["action"] == "lock" { NSApp.terminate(self) }
    }
    private func allowed(_ url: URL?) -> Bool { guard let url, let origin else { return false }; return url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload && (allowed(navigationAction.request.url) || navigationAction.request.url?.scheme == "blob") { decisionHandler(.download); return }
        if allowed(navigationAction.request.url) || navigationAction.request.url?.absoluteString == "about:blank" { decisionHandler(.allow); return }
        if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }; return nil
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard webView === self.webView, WorkspaceFrame(frame).isTrusted(by: origin), allowed(frame.request.url),
              let window, webView.window === window, window.isVisible, window.attachedSheet == nil, confirmation == nil else {
            completionHandler(false); return
        }
        let dialog = WorkspaceConfirmation(message: message) { [weak self] accepted in
            self?.confirmation = nil
            completionHandler(accepted)
        }
        confirmation = dialog
        dialog.alert.beginSheetModal(for: window) { response in dialog.finish(response) }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === self.webView else { return }
        confirmation?.cancel()
        guard origin != nil else { return }
        // Handling termination here takes over WebKit's automatic crash recovery.
        guard let page = webView.url, allowed(page),
              let request = recovery.request(for: page, now: ProcessInfo.processInfo.systemUptime),
              webView.load(request) != nil else { showFailure(); return }
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, allowed(frame.request.url) else { completionHandler(nil); return }
        let panel = NSOpenPanel(); panel.canChooseDirectories = parameters.allowsDirectories; panel.canChooseFiles = true; panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel(); panel.nameFieldStringValue = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        panel.beginSheetModal(for: window) { [weak self] result in
            guard let self, result == .OK, let target = panel.url else { completionHandler(nil); return }
            let file = PendingDownload(target: target)
            self.downloads[download] = file
            completionHandler(file.temporary)
        }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: download) else { return }
        do { try file.save() } catch { showDownloadFailure(error, target: file.target) }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let file = downloads.removeValue(forKey: download)
        file?.discard()
        // Closing the save panel cancels the download on purpose.
        if (error as? URLError)?.code != .cancelled { showDownloadFailure(error, target: file?.target) }
    }
}

struct WorkspaceRecovery {
    private var lastAttempt: TimeInterval?

    mutating func request(for workspacePage: URL, now: TimeInterval) -> URLRequest? {
        // Restore the gallery hash with the existing session cookie. Don't replay
        // a bootstrap or API request, or keep restarting a crashing page.
        guard workspacePage.path == "/", lastAttempt.map({ now - $0 >= 30 }) ?? true else { return nil }
        lastAttempt = now
        return URLRequest(url: workspacePage)
    }
}

struct WorkspaceFrame {
    let isMainFrame: Bool
    let scheme: String
    let host: String
    let port: Int

    func isTrusted(by origin: URL?) -> Bool {
        guard isMainFrame, let origin else { return false }
        return scheme == origin.scheme && host == origin.host && port == origin.port
    }
}

private extension WorkspaceFrame {
    @MainActor init(_ frame: WKFrameInfo) {
        let source = frame.securityOrigin
        self.init(isMainFrame: frame.isMainFrame, scheme: source.protocol, host: source.host, port: source.port)
    }
}

@MainActor
final class WorkspaceConfirmation {
    let alert = NSAlert()
    private var completion: ((Bool) -> Void)?

    init(message: String, completion: @escaping (Bool) -> Void) {
        self.completion = completion
        alert.icon = StudioStyle.badge("questionmark.bubble.fill")
        alert.messageText = message
        let cancel = alert.addButton(withTitle: String(localized: "Cancel"))
        let accept = alert.addButton(withTitle: String(localized: "OK"))
        cancel.keyEquivalent = "\u{1b}"
        accept.keyEquivalent = ""
    }

    func finish(_ response: NSApplication.ModalResponse) {
        // A window close can race the sheet's completion, including during endSheet.
        let reply = completion
        completion = nil
        reply?(response == .alertSecondButtonReturn)
    }

    func cancel() {
        finish(.cancel)
        let sheet = alert.window
        sheet.sheetParent?.endSheet(sheet, returnCode: .cancel)
    }
}

@MainActor
private enum StudioStyle {
    static let background = NSColor(srgbRed: 9/255, green: 15/255, blue: 31/255, alpha: 1)
    static let panel = NSColor(srgbRed: 22/255, green: 35/255, blue: 66/255, alpha: 1)
    static let field = NSColor(srgbRed: 12/255, green: 23/255, blue: 48/255, alpha: 1)
    static let accent = NSColor(srgbRed: 36/255, green: 85/255, blue: 230/255, alpha: 1)
    static let light = NSColor(srgbRed: 169/255, green: 201/255, blue: 1, alpha: 1)
    static let muted = NSColor(srgbRed: 180/255, green: 195/255, blue: 223/255, alpha: 1)

    static func frame(_ view: NSView, radius: CGFloat) {
        view.wantsLayer = true
        view.layer?.backgroundColor = panel.cgColor
        view.layer?.cornerRadius = radius
        view.layer?.cornerCurve = .continuous
        view.layer?.borderWidth = 1
        view.layer?.borderColor = light.withAlphaComponent(NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast ? 0.75 : 0.28).cgColor
    }

    static func badge(_ name: String) -> NSImage {
        let configuration = NSImage.SymbolConfiguration(pointSize: 28, weight: .medium)
            .applying(.init(paletteColors: [.white]))
        let mark = NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(configuration)
        let fill = NSGradient(colors: [accent.blended(withFraction: 0.3, of: light) ?? accent, accent, panel])
        let rim = light.withAlphaComponent(0.55)
        return NSImage(size: NSSize(width: 64, height: 64), flipped: false) { rect in
            let path = NSBezierPath(roundedRect: rect.insetBy(dx: 1, dy: 1), xRadius: 19, yRadius: 19)
            fill?.draw(in: path, angle: -55)
            rim.setStroke()
            path.stroke()
            if let mark {
                let point = NSPoint(x: rect.midX - mark.size.width / 2, y: rect.midY - mark.size.height / 2)
                mark.draw(at: point, from: .zero, operation: .sourceOver, fraction: 1)
            }
            return true
        }
    }
}

@MainActor
final class WorkspaceStatusView: NSView {
    enum State { case opening, failed }

    let message: String
    private var progress: NSProgressIndicator?
    private let glow = NSGradient(colors: [StudioStyle.accent.withAlphaComponent(0.55), StudioStyle.accent.withAlphaComponent(0.08), .clear])
    private let glint = NSGradient(colors: [StudioStyle.light.withAlphaComponent(0.23), .clear, .clear])

    init(state: State) {
        let opening = state == .opening
        let heading = opening ? "Banana Studio" : "The local workspace could not start."
        let detail = opening ? "Opening your local workspace…" : "Reopen Banana Studio. Your data is kept on this Mac."
        message = "\(heading) \(detail)"
        super.init(frame: .zero)

        let icon = NSImageView(image: StudioStyle.badge(opening ? "square.grid.2x2.fill" : "exclamationmark.triangle.fill"))
        icon.setAccessibilityElement(false)
        let title = NSTextField(wrappingLabelWithString: heading)
        title.font = .systemFont(ofSize: opening ? 26 : 21, weight: .semibold)
        title.textColor = .white
        title.alignment = .center
        let caption = NSTextField(wrappingLabelWithString: detail)
        caption.font = .systemFont(ofSize: 15)
        caption.textColor = StudioStyle.muted
        caption.alignment = .center
        let status = NSStackView(views: [caption])
        status.alignment = .centerY
        if opening && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            let spinner = NSProgressIndicator()
            spinner.style = .spinning
            spinner.controlSize = .small
            spinner.isIndeterminate = true
            spinner.setAccessibilityLabel(detail)
            status.insertArrangedSubview(spinner, at: 0)
            progress = spinner
        }

        let card = NSStackView(views: [icon, title, status])
        card.orientation = .vertical
        card.alignment = .centerX
        card.edgeInsets = NSEdgeInsets(top: 32, left: 24, bottom: 32, right: 24)
        card.spacing = 8
        card.setCustomSpacing(18, after: icon)
        StudioStyle.frame(card, radius: 26)
        card.translatesAutoresizingMaskIntoConstraints = false
        addSubview(card)
        let width = card.widthAnchor.constraint(equalToConstant: 462)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: centerXAnchor),
            card.centerYAnchor.constraint(equalTo: centerYAnchor),
            card.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, constant: -32), width,
            title.widthAnchor.constraint(equalTo: card.widthAnchor, constant: -48),
            status.widthAnchor.constraint(lessThanOrEqualTo: card.widthAnchor, constant: -48)
        ])
    }

    required init?(coder: NSCoder) { return nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window == nil { progress?.stopAnimation(nil) } else { progress?.startAnimation(nil) }
    }

    override func draw(_ dirtyRect: NSRect) {
        StudioStyle.background.setFill()
        dirtyRect.fill()
        glow?.draw(in: bounds, relativeCenterPosition: NSPoint(x: -0.74, y: 0.96))
        glint?.draw(in: bounds, relativeCenterPosition: NSPoint(x: 0.83, y: 0.9))
    }
}

@MainActor
struct ProviderKeyDialog {
    let alert = NSAlert()
    let rows: [(key: ProviderKey, field: NSSecureTextField, remove: NSButton)]

    init(availableSize: NSSize? = nil, isSaved: (ProviderKey) -> Bool) {
        let available = availableSize ?? NSScreen.main?.visibleFrame.size ?? NSSize(width: 760, height: 560)
        rows = ProviderKey.allCases.map { key in
            let saved = isSaved(key)
            let field = NSSecureTextField()
            field.controlSize = .large
            field.font = .systemFont(ofSize: 14)
            field.bezelStyle = .roundedBezel
            field.backgroundColor = StudioStyle.field
            field.textColor = .white
            field.placeholderAttributedString = NSAttributedString(string: saved ? "Saved in Keychain" : "Paste your API key",
                                                                    attributes: [.foregroundColor: saved ? StudioStyle.light : StudioStyle.muted])
            field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
            field.setContentHuggingPriority(.defaultLow, for: .horizontal)
            field.setAccessibilityLabel("\(key.label) API key")
            field.setAccessibilityHelp(saved ? "Saved in Keychain. Leave blank to keep this key." : "Paste your API key.")
            let remove = NSButton(checkboxWithTitle: "Remove", target: nil, action: nil)
            remove.setAccessibilityLabel("Remove \(key.label) API key")
            remove.toolTip = "Remove the \(key.label) key instead of replacing it when you save."
            return (key, field, remove)
        }

        alert.icon = StudioStyle.badge("key.fill")
        alert.messageText = "Provider API Keys"
        alert.informativeText = "Add only the providers you use. Choose Auto or a provider in AI settings."
        let save = alert.addButton(withTitle: "Save")
        save.keyEquivalent = "\r"
        save.bezelColor = StudioStyle.accent
        alert.addButton(withTitle: "Cancel").keyEquivalent = "\u{1b}"

        let grid = NSGridView(views: rows.map { row -> [NSView] in
            let label = NSTextField(labelWithString: row.key.label)
            label.font = .systemFont(ofSize: 13, weight: .medium)
            label.textColor = .white
            return [label, row.field, row.remove]
        })
        grid.rowSpacing = 8
        grid.columnSpacing = 12
        grid.yPlacement = .center
        grid.column(at: 1).xPlacement = .fill

        let security = NSTextField(labelWithString: "Keys stay in macOS Keychain.")
        security.font = .systemFont(ofSize: 14, weight: .semibold)
        security.textColor = StudioStyle.light
        let instructions = NSTextField(wrappingLabelWithString: "Blank fields keep existing keys. Remove clears a saved key.")
        let providers = NSTextField(wrappingLabelWithString: "OpenRouter can cover text, images and supported Seedance video; fal.ai covers images and video; Anthropic runs Claude Opus 5.5 directly.")
        let width = min(552, available.width - 112)
        let scrollerWidth = NSScroller.scrollerWidth(for: .regular, scrollerStyle: .legacy)
        let form = NSStackView(views: [security, instructions, grid, providers])
        form.orientation = .vertical
        form.alignment = .leading
        form.edgeInsets = NSEdgeInsets(top: 16, left: 18, bottom: 16, right: 18)
        form.spacing = 14
        form.setCustomSpacing(3, after: security)
        for text in [instructions, providers] {
            text.textColor = StudioStyle.muted
            text.font = .systemFont(ofSize: 13)
            text.preferredMaxLayoutWidth = width - 36 - scrollerWidth
            text.widthAnchor.constraint(equalTo: form.widthAnchor, constant: -36).isActive = true
        }
        grid.widthAnchor.constraint(equalTo: form.widthAnchor, constant: -36).isActive = true

        // Only the form scrolls. Measure native alert chrome so Save and Cancel stay on screen.
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: width, height: 160))
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        StudioStyle.frame(scroll, radius: 18)
        scroll.layer?.masksToBounds = true
        alert.accessoryView = scroll
        alert.layout()
        let chrome = alert.window.frame.height - scroll.frame.height
        let measure = form.widthAnchor.constraint(equalToConstant: scroll.contentSize.width)
        measure.isActive = true
        let height = ceil(form.fittingSize.height)
        measure.isActive = false
        scroll.setFrameSize(NSSize(width: width, height: min(height, max(96, available.height - chrome - 24))))
        // Stack views ignore their frame by default and would shrink to the grid's natural width.
        form.translatesAutoresizingMaskIntoConstraints = true
        form.frame = NSRect(origin: .zero, size: NSSize(width: scroll.contentSize.width, height: height))
        form.autoresizingMask = [.width]
        scroll.documentView = form
        alert.layout()
        alert.window.backgroundColor = StudioStyle.background
        alert.window.initialFirstResponder = rows.first?.field
        form.scroll(.init(x: 0, y: form.isFlipped ? 0 : max(0, form.bounds.height - scroll.contentSize.height)))
    }
}
