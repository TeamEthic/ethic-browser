import SwiftUI
import WebKit
import UIKit

final class BrowserTab: NSObject, ObservableObject, Identifiable {
    let id = UUID()
    let isPrivate: Bool
    let webView: WKWebView
    weak var store: BrowserStore?

    @Published var title: String = "Новая вкладка"
    @Published var url: URL?
    @Published var isLoading = false
    @Published var progress: Double = 0
    @Published var canGoBack = false
    @Published var canGoForward = false
    @Published var isPinned = false
    @Published var isMuted = false
    @Published var showsStartPage = true

    private var observers: [NSKeyValueObservation] = []

    init(configuration: WKWebViewConfiguration, isPrivate: Bool, store: BrowserStore) {
        self.isPrivate = isPrivate
        self.store = store
        self.webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        if #available(iOS 16.4, *) { webView.isInspectable = true }

        observers.append(webView.observe(\.title, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let t = wv.title, !t.isEmpty { self.title = t }
            }
        })
        observers.append(webView.observe(\.url, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let u = wv.url {
                    self.url = u
                    self.showsStartPage = false
                }
            }
        })
        observers.append(webView.observe(\.isLoading, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async { self?.isLoading = wv.isLoading }
        })
        observers.append(webView.observe(\.estimatedProgress, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async { self?.progress = wv.estimatedProgress }
        })
        observers.append(webView.observe(\.canGoBack, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async { self?.canGoBack = wv.canGoBack }
        })
        observers.append(webView.observe(\.canGoForward, options: [.new]) { [weak self] wv, _ in
            DispatchQueue.main.async { self?.canGoForward = wv.canGoForward }
        })
    }

    deinit {
        observers.forEach { $0.invalidate() }
    }

    var displayHost: String {
        guard let host = url?.host else { return "" }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    func load(_ target: URL) {
        showsStartPage = false
        url = target
        webView.load(URLRequest(url: target))
    }

    func reload() {
        if showsStartPage { return }
        if webView.url == nil, let u = url { webView.load(URLRequest(url: u)) } else { webView.reload() }
    }

    func setMuted(_ muted: Bool) {
        isMuted = muted
        webView.setAllMediaPlaybackSuspended(muted, completionHandler: nil)
    }

    fileprivate func present(_ vc: UIViewController) {
        guard let top = UIApplication.topViewController else { return }
        if let pop = vc.popoverPresentationController {
            pop.sourceView = top.view
            pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        top.present(vc, animated: true)
    }
}

// MARK: - Навигация
extension BrowserTab: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let target = navigationAction.request.url, let scheme = target.scheme?.lowercased() else {
            decisionHandler(.allow); return
        }
        if ["http", "https", "about", "data", "blob", "file", "javascript"].contains(scheme) {
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download); return
            }
            decisionHandler(.allow); return
        }
        // tel:, mailto:, itms-apps:, tg: и т.п. — отдаём системе
        decisionHandler(.cancel)
        UIApplication.shared.open(target, options: [:], completionHandler: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download); return
        }
        if let http = navigationResponse.response as? HTTPURLResponse,
           let disp = http.value(forHTTPHeaderField: "Content-Disposition"),
           disp.lowercased().hasPrefix("attachment") {
            decisionHandler(.download); return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = store?.downloads
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = store?.downloads
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        store?.recordHistory(for: self)
        store?.saveSession()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handle(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handle(error)
    }

    private func handle(_ error: Error) {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && (ns.code == 102 || ns.code == 204) { return } // frame load interrupted / plugin handled
        let failing = (ns.userInfo[NSURLErrorFailingURLStringErrorKey] as? String) ?? url?.absoluteString ?? ""
        let html = ErrorPage.html(message: ns.localizedDescription, url: failing)
        webView.loadHTMLString(html, baseURL: URL(string: failing))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

// MARK: - UI (новые окна, диалоги, камера/микрофон)
extension BrowserTab: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let store = store else { return nil }
        let tab = store.openPopupTab(configuration: configuration, from: self)
        return tab.webView
    }

    func webViewDidClose(_ webView: WKWebView) {
        store?.close(self)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.prompt)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        if UIApplication.topViewController == nil { completionHandler(); return }
        present(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        if UIApplication.topViewController == nil { completionHandler(false); return }
        present(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: frame.securityOrigin.host, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text) })
        if UIApplication.topViewController == nil { completionHandler(nil); return }
        present(a)
    }
}

enum ErrorPage {
    static func html(message: String, url: String) -> String {
        let esc: (String) -> String = { s in
            s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
        }
        return """
        <!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Не удалось открыть страницу</title><style>
        body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(900px 500px at 50% -10%,#1a1a1f 0%,#000 60%);color:#f5f5f7;font:15px/1.5 -apple-system,system-ui,sans-serif;text-align:center}
        .w{padding:28px;max-width:520px}h1{font-size:24px;margin:0 0 8px;background:linear-gradient(180deg,#fff,#e4e4e7 55%,#9ca3af);-webkit-background-clip:text;color:transparent}
        p{color:#86868b;word-break:break-word}a{display:inline-block;margin-top:14px;padding:10px 20px;border-radius:999px;background:#f5f5f7;color:#000;text-decoration:none;font-weight:600}
        </style></head><body><div class="w"><h1>Не удалось открыть страницу</h1><p>\(esc(message))</p><p>\(esc(url))</p><a href="\(esc(url))">Повторить</a></div></body></html>
        """
    }
}
