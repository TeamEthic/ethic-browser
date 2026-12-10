import SwiftUI
import WebKit
import UIKit

final class BrowserStore: ObservableObject {
    static let messengerURL = URL(string: "https://ethicmessenger.duckdns.org:8443/")!

    @Published var tabs: [BrowserTab] = []
    @Published var activeID: UUID?
    @Published var history: [SavedPage] = []
    @Published var bookmarks: [SavedPage] = []
    @Published var sheet: BrowserSheet?
    @Published var showMessenger = false
    @Published var toast: String?

    @Published var adblockEnabled: Bool { didSet { defaults.set(adblockEnabled, forKey: "adblock"); applyRules() } }
    @Published var searchEngine: SearchEngine { didSet { defaults.set(searchEngine.rawValue, forKey: "engine") } }
    @Published var allowlist: [String] { didSet { defaults.set(allowlist, forKey: "allowlist"); recompileRules() } }

    let downloads = DownloadManager()
    private(set) var closed: [ClosedTab] = []
    private var ruleList: WKContentRuleList?
    private var privateDataStore: WKWebsiteDataStore?
    private let defaults = UserDefaults.standard
    let processPool = WKProcessPool()

    lazy var messenger: MessengerController = MessengerController(store: self)

    init() {
        let d = UserDefaults.standard
        adblockEnabled = d.object(forKey: "adblock") as? Bool ?? true
        searchEngine = SearchEngine(rawValue: d.string(forKey: "engine") ?? "") ?? .duckduckgo
        allowlist = d.stringArray(forKey: "allowlist") ?? []
        history = load([SavedPage].self, "history") ?? []
        bookmarks = load([SavedPage].self, "bookmarks") ?? []
        restoreSession()
        recompileRules()
    }

    // MARK: - Вкладки
    var activeTab: BrowserTab? { tabs.first { $0.id == activeID } ?? tabs.first }
    var pinnedTabs: [BrowserTab] { tabs.filter { $0.isPinned } }
    var regularTabs: [BrowserTab] { tabs.filter { !$0.isPinned } }
    var hasPrivateTabs: Bool { tabs.contains { $0.isPrivate } }

    func makeConfiguration(isPrivate: Bool) -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.processPool = processPool
        if isPrivate {
            if privateDataStore == nil { privateDataStore = WKWebsiteDataStore.nonPersistent() }
            c.websiteDataStore = privateDataStore!
        } else {
            c.websiteDataStore = WKWebsiteDataStore.default()
        }
        c.allowsInlineMediaPlayback = true
        c.allowsPictureInPictureMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.defaultWebpagePreferences.preferredContentMode = .recommended
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(iOS 15.4, *) { c.preferences.isElementFullscreenEnabled = true }
        if adblockEnabled, let r = ruleList { c.userContentController.add(r) }
        return c
    }

    @discardableResult
    func newTab(url: URL? = nil, isPrivate: Bool = false, at index: Int? = nil, activate: Bool = true) -> BrowserTab {
        let tab = BrowserTab(configuration: makeConfiguration(isPrivate: isPrivate), isPrivate: isPrivate, store: self)
        if let i = index, i <= tabs.count { tabs.insert(tab, at: i) } else { tabs.append(tab) }
        if let u = url { tab.load(u) }
        if activate { activeID = tab.id }
        saveSession()
        return tab
    }

    func openPopupTab(configuration: WKWebViewConfiguration, from opener: BrowserTab) -> BrowserTab {
        let tab = BrowserTab(configuration: configuration, isPrivate: opener.isPrivate, store: self)
        tab.showsStartPage = false
        let idx = (tabs.firstIndex { $0 === opener } ?? (tabs.count - 1)) + 1
        tabs.insert(tab, at: min(idx, tabs.count))
        activeID = tab.id
        return tab
    }

    func select(_ tab: BrowserTab) { activeID = tab.id }

    func close(_ tab: BrowserTab) {
        guard let idx = tabs.firstIndex(where: { $0 === tab }) else { return }
        closed.append(ClosedTab(url: tab.url, title: tab.title, isPrivate: tab.isPrivate, index: idx))
        if closed.count > 25 { closed.removeFirst() }
        tab.webView.stopLoading()
        tab.webView.navigationDelegate = nil
        tab.webView.uiDelegate = nil
        tabs.remove(at: idx)
        if activeID == tab.id {
            if tabs.isEmpty { activeID = nil } else { activeID = tabs[min(idx, tabs.count - 1)].id }
        }
        if !hasPrivateTabs { privateDataStore = nil }
        if tabs.isEmpty { newTab() }
        saveSession()
    }

    func closeOthers(_ tab: BrowserTab) {
        for t in tabs where t !== tab && !t.isPinned { close(t) }
        activeID = tab.id
    }

    func closeToRight(_ tab: BrowserTab) {
        guard let idx = tabs.firstIndex(where: { $0 === tab }) else { return }
        for t in tabs.suffix(from: idx + 1) where !t.isPinned { close(t) }
    }

    var canReopenClosed: Bool { !closed.isEmpty }

    func reopenClosed() {
        guard let c = closed.popLast() else { return }
        newTab(url: c.url, isPrivate: c.isPrivate, at: min(c.index, tabs.count))
    }

    func newTabRight(of tab: BrowserTab) {
        let idx = (tabs.firstIndex { $0 === tab } ?? tabs.count - 1) + 1
        newTab(isPrivate: tab.isPrivate, at: idx)
    }

    func duplicate(_ tab: BrowserTab) {
        let idx = (tabs.firstIndex { $0 === tab } ?? tabs.count - 1) + 1
        newTab(url: tab.url, isPrivate: tab.isPrivate, at: idx)
    }

    /// Закрепление выбирает сам пользователь — по умолчанию закреплённых вкладок нет
    func togglePin(_ tab: BrowserTab) {
        guard !tab.isPrivate else { return }
        tab.isPinned.toggle()
        tabs.removeAll { $0 === tab }
        let lastPinned = tabs.lastIndex { $0.isPinned }
        if tab.isPinned {
            tabs.insert(tab, at: (lastPinned ?? -1) + 1)
        } else {
            tabs.insert(tab, at: (lastPinned ?? -1) + 1)
        }
        objectWillChange.send()
        saveSession()
    }

    func move(_ tab: BrowserTab, before target: BrowserTab) {
        guard tab !== target, tab.isPinned == target.isPinned,
              let from = tabs.firstIndex(where: { $0 === tab }) else { return }
        tabs.remove(at: from)
        let to = tabs.firstIndex(where: { $0 === target }) ?? tabs.count
        tabs.insert(tab, at: to)
        saveSession()
    }

    /// «Огонь»: закрыть все приватные вкладки и сжечь их данные
    func burnPrivate() {
        for t in tabs where t.isPrivate { close(t) }
        closed.removeAll { $0.isPrivate }
        privateDataStore = nil
        flash("Приватные данные сожжены")
    }

    func clearAllWebsiteData() {
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast) { [weak self] in
            self?.flash("Данные сайтов очищены")
        }
    }

    // MARK: - Навигация
    func resolve(_ input: String) -> URL? {
        let t = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return nil }
        if t.range(of: "^[a-zA-Z][a-zA-Z0-9+.-]*:", options: .regularExpression) != nil,
           let u = URL(string: t), let scheme = u.scheme?.lowercased(),
           ["http", "https", "about", "data", "file"].contains(scheme) || t.contains("://") {
            if scheme == "localhost" { return URL(string: "http://" + t) }
            return u
        }
        if !t.contains(" "), t.contains(".") || t.hasPrefix("localhost"),
           let u = URL(string: (t.hasPrefix("localhost") ? "http://" : "https://") + t), u.host != nil {
            return u
        }
        return searchEngine.searchURL(t)
    }

    func navigate(_ input: String, in tab: BrowserTab? = nil) {
        guard let url = resolve(input) else { return }
        let target = tab ?? activeTab ?? newTab()
        target.load(url)
    }

    func open(_ url: URL, newTab inNew: Bool = false) {
        if inNew || activeTab == nil { newTab(url: url) } else { activeTab?.load(url) }
    }

    func handleIncoming(_ url: URL) {
        if url.scheme == "ethic" {
            let rest = url.absoluteString.replacingOccurrences(of: "ethic://", with: "")
            if rest.hasPrefix("messenger") { showMessenger = true; return }
            if let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let q = comps.queryItems?.first(where: { $0.name == "url" })?.value, let u = URL(string: q) {
                newTab(url: u); return
            }
            if let u = resolve(rest) { newTab(url: u) }
        } else {
            newTab(url: url)
        }
    }

    // MARK: - История и закладки
    func recordHistory(for tab: BrowserTab) {
        guard !tab.isPrivate, let u = tab.webView.url, let s = u.scheme, s.hasPrefix("http") else { return }
        let title = tab.webView.title?.isEmpty == false ? tab.webView.title! : (u.host ?? u.absoluteString)
        if title == "Не удалось открыть страницу" { return }
        if let first = history.first, first.url == u.absoluteString {
            history[0].title = title; history[0].date = Date()
        } else {
            history.insert(SavedPage(title: title, url: u.absoluteString), at: 0)
        }
        if history.count > 3000 { history.removeLast(history.count - 3000) }
        persist(history, "history")
    }

    func removeHistory(_ ids: Set<UUID>) { history.removeAll { ids.contains($0.id) }; persist(history, "history") }
    func clearHistory() { history.removeAll(); persist(history, "history") }

    func isBookmarked(_ url: URL?) -> Bool {
        guard let s = url?.absoluteString else { return false }
        return bookmarks.contains { $0.url == s }
    }

    func toggleBookmark(_ tab: BrowserTab) {
        guard let u = tab.url, !tab.showsStartPage else { return }
        if let i = bookmarks.firstIndex(where: { $0.url == u.absoluteString }) {
            bookmarks.remove(at: i); flash("Удалено из закладок")
        } else {
            bookmarks.insert(SavedPage(title: tab.title, url: u.absoluteString), at: 0); flash("Добавлено в закладки")
        }
        persist(bookmarks, "bookmarks")
    }

    func removeBookmarks(_ ids: Set<UUID>) { bookmarks.removeAll { ids.contains($0.id) }; persist(bookmarks, "bookmarks") }
    func moveBookmarks(from: IndexSet, to: Int) { bookmarks.move(fromOffsets: from, toOffset: to); persist(bookmarks, "bookmarks") }

    // MARK: - Блокировщик
    func recompileRules() {
        AdBlocker.compile(allowlist: allowlist) { [weak self] list in
            self?.ruleList = list
            self?.applyRules()
        }
    }

    func applyRules() {
        for t in tabs {
            let ucc = t.webView.configuration.userContentController
            ucc.removeAllContentRuleLists()
            if adblockEnabled, let r = ruleList { ucc.add(r) }
        }
    }

    func isSiteAllowed(_ host: String?) -> Bool {
        guard let h = host else { return false }
        return (AdBlocker.builtinAllow + allowlist).contains { h == $0 || h.hasSuffix("." + $0) }
    }

    func toggleSiteAllow(_ host: String?) {
        guard var h = host, !h.isEmpty else { return }
        if h.hasPrefix("www.") { h = String(h.dropFirst(4)) }
        if allowlist.contains(h) { allowlist.removeAll { $0 == h } } else { allowlist.append(h) }
        activeTab?.reload()
    }

    // MARK: - Сессия
    func saveSession() {
        let list = tabs.filter { !$0.isPrivate }.map { SessionTab(url: $0.url?.absoluteString ?? "", title: $0.title, pinned: $0.isPinned) }
        persist(list, "session")
        if let a = activeTab, let i = tabs.filter({ !$0.isPrivate }).firstIndex(where: { $0 === a }) { defaults.set(i, forKey: "sessionActive") }
    }

    private func restoreSession() {
        let saved = load([SessionTab].self, "session") ?? []
        for s in saved {
            let tab = BrowserTab(configuration: makeConfiguration(isPrivate: false), isPrivate: false, store: self)
            tab.isPinned = s.pinned
            tab.title = s.title.isEmpty ? "Новая вкладка" : s.title
            if let u = URL(string: s.url), u.scheme != nil {
                tab.url = u
                tab.showsStartPage = false
                tab.webView.load(URLRequest(url: u))
            }
            tabs.append(tab)
        }
        if tabs.isEmpty {
            let t = BrowserTab(configuration: makeConfiguration(isPrivate: false), isPrivate: false, store: self)
            tabs.append(t)
        }
        let ai = defaults.integer(forKey: "sessionActive")
        activeID = tabs[min(max(ai, 0), tabs.count - 1)].id
    }

    // MARK: - Утилиты
    func flash(_ text: String) {
        DispatchQueue.main.async {
            withAnimation { self.toast = text }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
                withAnimation { if self.toast == text { self.toast = nil } }
            }
        }
    }

    private func persist<T: Encodable>(_ value: T, _ key: String) {
        if let d = try? JSONEncoder().encode(value) { defaults.set(d, forKey: key) }
    }

    private func load<T: Decodable>(_ type: T.Type, _ key: String) -> T? {
        guard let d = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(type, from: d)
    }
}
