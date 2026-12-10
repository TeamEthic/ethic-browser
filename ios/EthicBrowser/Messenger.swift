import SwiftUI
import WebKit
import UIKit

/// Ethic Messenger в выдвижной боковой панели — компактная раскладка, как в десктопном Ethic Browser.
/// Веб-вью живёт всё время работы приложения: вход и звонки не обрываются, когда панель скрыта.
final class MessengerController: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    weak var store: BrowserStore?
    @Published var isLoading = false
    private var started = false
    private var loadingObs: NSKeyValueObservation?

    lazy var webView: WKWebView = {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = WKWebsiteDataStore.default()
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        if let css = MessengerController.compactCSS() {
            let js = "(function(){var s=document.createElement('style');s.id='ethic-browser-compact';s.textContent=\(css);(document.head||document.documentElement).appendChild(s);document.documentElement.classList.add('in-ethic-browser');})();"
            c.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let wv = WKWebView(frame: .zero, configuration: c)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.isOpaque = false
        wv.backgroundColor = .black
        wv.scrollView.backgroundColor = .black
        if #available(iOS 16.4, *) { wv.isInspectable = true }
        loadingObs = wv.observe(\.isLoading, options: [.new]) { [weak self] w, _ in
            DispatchQueue.main.async { self?.isLoading = w.isLoading }
        }
        return wv
    }()

    init(store: BrowserStore) {
        self.store = store
        super.init()
    }

    func startIfNeeded() {
        guard !started else { return }
        started = true
        webView.load(URLRequest(url: BrowserStore.messengerURL))
    }

    func reload() {
        if webView.url == nil { webView.load(URLRequest(url: BrowserStore.messengerURL)) } else { webView.reload() }
    }

    /// CSS как JS-строковый литерал (JSON-экранирование)
    static func compactCSS() -> String? {
        guard let url = Bundle.main.url(forResource: "messenger-compact", withExtension: "css"),
              let css = try? String(contentsOf: url, encoding: .utf8),
              let data = try? JSONSerialization.data(withJSONObject: [css], options: []),
              var s = String(data: data, encoding: .utf8) else { return nil }
        // [ "..." ] -> "..."
        s.removeFirst(); s.removeLast()
        return s
    }

    private func isMessengerHost(_ host: String?) -> Bool {
        return host == BrowserStore.messengerURL.host
    }

    // Ссылки на внешние сайты открываем во вкладке браузера, а не в панели
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = navigationAction.request.url else { decisionHandler(.allow); return }
        let scheme = u.scheme?.lowercased() ?? ""
        if navigationAction.targetFrame?.isMainFrame == true, scheme.hasPrefix("http"), !isMessengerHost(u.host) {
            decisionHandler(.cancel)
            store?.newTab(url: u)
            store?.showMessenger = false
            return
        }
        if !["http", "https", "about", "data", "blob"].contains(scheme) {
            decisionHandler(.cancel)
            UIApplication.shared.open(u, options: [:], completionHandler: nil)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = navigationAction.request.url {
            store?.newTab(url: u)
            store?.showMessenger = false
        }
        return nil
    }

    // Микрофон и камера для звонков Ethic — без лишних вопросов (системное разрешение iOS всё равно спросит один раз)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(isMessengerHost(origin.host) ? .grant : .prompt)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let top = UIApplication.topViewController else { completionHandler(); return }
        let a = UIAlertController(title: "Ethic Messenger", message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let top = UIApplication.topViewController else { completionHandler(false); return }
        let a = UIAlertController(title: "Ethic Messenger", message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        top.present(a, animated: true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
}

struct WebViewHost: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        let container = UIView()
        container.backgroundColor = .black
        attach(to: container)
        return container
    }

    func updateUIView(_ uiView: UIView, context: Context) {
        if webView.superview !== uiView {
            uiView.subviews.forEach { $0.removeFromSuperview() }
            attach(to: uiView)
        }
    }

    private func attach(to container: UIView) {
        webView.removeFromSuperview()
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])
    }
}

struct MessengerPanel: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var messenger: MessengerController

    var body: some View {
        GeometryReader { geo in
            HStack(spacing: 0) {
                Color.black.opacity(0.45)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation(.spring(response: 0.35, dampingFraction: 0.9)) { store.showMessenger = false } }
                VStack(spacing: 0) {
                    HStack(spacing: 10) {
                        Image("EthicLogo").resizable().scaledToFit().frame(width: 22, height: 22).clipShape(RoundedRectangle(cornerRadius: 6))
                        Text("Ethic Messenger").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.sheen)
                        Spacer()
                        if messenger.isLoading { ProgressView().scaleEffect(0.7) }
                        Button { messenger.reload() } label: { Image(systemName: "arrow.clockwise") }
                        Button { store.newTab(url: BrowserStore.messengerURL); store.showMessenger = false } label: { Image(systemName: "arrow.up.right.square") }
                        Button { withAnimation(.spring(response: 0.35, dampingFraction: 0.9)) { store.showMessenger = false } } label: { Image(systemName: "xmark") }
                    }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(Theme.fg)
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(Theme.bgElev)
                    Divider().background(Theme.line)
                    WebViewHost(webView: messenger.webView)
                }
                .frame(width: min(geo.size.width * 0.9, 430))
                .background(Color.black)
                .overlay(Rectangle().fill(Theme.line2).frame(width: 1), alignment: .leading)
                .shadow(color: .black.opacity(0.6), radius: 24, x: -6, y: 0)
            }
        }
        .onAppear { messenger.startIfNeeded() }
    }
}
