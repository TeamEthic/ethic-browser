import SwiftUI
import WebKit
import UIKit

struct ContentView: View {
    @EnvironmentObject var store: BrowserStore
    @State private var messengerStarted = false

    var body: some View {
        ZStack(alignment: .top) {
            Theme.bg.ignoresSafeArea()
            if let tab = store.activeTab {
                BrowserChrome(tab: tab)
            }
            if let t = store.toast {
                Text(t)
                    .font(.system(size: 13, weight: .semibold))
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .background(Capsule().fill(Theme.bgHi))
                    .overlay(Capsule().stroke(Theme.line2, lineWidth: 1))
                    .padding(.top, 100)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(3)
            }
            if messengerStarted {
                MessengerPanel(messenger: store.messenger)
                    .offset(x: store.showMessenger ? 0 : UIScreen.main.bounds.width + 40)
                    .opacity(store.showMessenger ? 1 : 0.001)
                    .allowsHitTesting(store.showMessenger)
                    .ignoresSafeArea(.container, edges: .bottom)
                    .zIndex(2)
            }
        }
        .animation(.spring(response: 0.35, dampingFraction: 0.9), value: store.showMessenger)
        .onChange(of: store.showMessenger) { v in if v { messengerStarted = true } }
        .sheet(item: $store.sheet) { s in
            switch s {
            case .tabs: TabsOverview().environmentObject(store)
            case .history: HistoryView().environmentObject(store)
            case .bookmarks: BookmarksView().environmentObject(store)
            case .settings: SettingsView().environmentObject(store)
            case .downloads: DownloadsView(downloads: store.downloads)
            }
        }
    }
}

/// Вкладки, адресная строка, страница и нижняя панель для активной вкладки
struct BrowserChrome: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab

    var body: some View {
        VStack(spacing: 0) {
            TabStrip()
            AddressBar(tab: tab)
            ZStack {
                WebViewHost(webView: tab.webView)
                    .opacity(tab.showsStartPage ? 0 : 1)
                if tab.showsStartPage {
                    StartPage(tab: tab)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            BottomBar(tab: tab)
        }
        .background((tab.isPrivate ? Theme.privateTint : Theme.bg).ignoresSafeArea())
    }
}

// MARK: - Полоса вкладок
struct TabStrip: View {
    @EnvironmentObject var store: BrowserStore

    var body: some View {
        HStack(spacing: 6) {
            ScrollViewReader { proxy in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.tabs) { t in
                            TabChip(tab: t, active: t.id == store.activeTab?.id)
                                .id(t.id)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                }
                .onChange(of: store.activeID) { id in
                    if let id = id { withAnimation { proxy.scrollTo(id, anchor: .center) } }
                }
            }
            Button { store.newTab() } label: {
                Image(systemName: "plus").font(.system(size: 15, weight: .semibold))
                    .frame(width: 34, height: 34)
                    .background(Circle().fill(Theme.bgAlt))
            }
            .contextMenu {
                Button { store.newTab() } label: { Label("Новая вкладка", systemImage: "plus.square") }
                Button { store.newTab(isPrivate: true) } label: { Label("Новая приватная вкладка", systemImage: "eyeglasses") }
            }
            .padding(.trailing, 10)
        }
        .frame(height: 46)
        .background(Theme.bg)
    }
}

struct Favicon: View {
    let url: URL?
    var size: CGFloat = 16
    var isPrivate = false

    var body: some View {
        Group {
            if isPrivate {
                Image(systemName: "eyeglasses").font(.system(size: size * 0.8, weight: .semibold)).foregroundColor(Color(hex: 0xC9A7FF))
            } else if let f = faviconURL(for: url) {
                AsyncImage(url: f) { phase in
                    if let img = phase.image { img.resizable().scaledToFit() }
                    else { Image(systemName: "globe").resizable().scaledToFit().foregroundColor(Theme.muted).padding(1) }
                }
            } else {
                Image("EthicLogo").resizable().scaledToFit()
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.25))
    }
}

struct TabChip: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab
    let active: Bool

    var body: some View {
        Group {
            if tab.isPinned {
                Favicon(url: tab.url, size: 18)
                    .frame(width: 42, height: 34)
            } else {
                HStack(spacing: 8) {
                    if tab.isLoading { ProgressView().scaleEffect(0.6).frame(width: 16, height: 16) }
                    else { Favicon(url: tab.showsStartPage ? nil : tab.url, size: 16, isPrivate: tab.isPrivate) }
                    Text(tab.showsStartPage ? "Новая вкладка" : tab.title)
                        .lineLimit(1)
                        .font(.system(size: 12.5, weight: active ? .semibold : .regular))
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if tab.isMuted { Image(systemName: "speaker.slash.fill").font(.system(size: 10)).foregroundColor(Theme.muted) }
                    Button { withAnimation(.easeOut(duration: 0.2)) { store.close(tab) } } label: {
                        Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).frame(width: 20, height: 20)
                    }
                    .foregroundColor(Theme.muted)
                    .opacity(active ? 1 : 0.6)
                }
                .padding(.leading, 12).padding(.trailing, 6)
                .frame(width: 168, height: 34)
            }
        }
        .foregroundColor(active ? Theme.fg : Theme.muted)
        .background(
            RoundedRectangle(cornerRadius: 12)
                .fill(active ? (tab.isPrivate ? Color(hex: 0x2E2140) : Theme.bgAlt) : Color.white.opacity(0.03))
        )
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(active ? Theme.line2 : Theme.line, lineWidth: 1))
        .contentShape(RoundedRectangle(cornerRadius: 12))
        .onTapGesture { store.select(tab) }
        .contextMenu { TabMenu(tab: tab) }
        .onDrag { NSItemProvider(object: tab.id.uuidString as NSString) }
        .onDrop(of: ["public.text"], isTargeted: nil) { providers in
            guard let p = providers.first else { return false }
            _ = p.loadObject(ofClass: NSString.self) { obj, _ in
                guard let s = obj as? String, let id = UUID(uuidString: s) else { return }
                DispatchQueue.main.async {
                    if let moving = store.tabs.first(where: { $0.id == id }) { withAnimation { store.move(moving, before: tab) } }
                }
            }
            return true
        }
        .transition(.scale(scale: 0.9).combined(with: .opacity))
    }
}

/// Меню вкладки — как в десктопном Ethic Browser (в стиле DuckDuckGo)
struct TabMenu: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab

    var body: some View {
        Button { store.newTabRight(of: tab) } label: { Label("Новая вкладка справа", systemImage: "plus.square.on.square") }
        Button { tab.reload() } label: { Label("Обновить", systemImage: "arrow.clockwise") }
        Button { store.duplicate(tab) } label: { Label("Дублировать вкладку", systemImage: "square.on.square") }
        if !tab.isPrivate {
            Button { store.togglePin(tab) } label: {
                Label(tab.isPinned ? "Открепить вкладку" : "Закрепить вкладку", systemImage: tab.isPinned ? "pin.slash" : "pin")
            }
        }
        Button { tab.setMuted(!tab.isMuted) } label: {
            Label(tab.isMuted ? "Включить звук на вкладке" : "Выключить звук на вкладке", systemImage: tab.isMuted ? "speaker.wave.2" : "speaker.slash")
        }
        if !tab.showsStartPage {
            Button { store.toggleBookmark(tab) } label: {
                Label(store.isBookmarked(tab.url) ? "Удалить из закладок" : "Добавить в закладки", systemImage: store.isBookmarked(tab.url) ? "star.slash" : "star")
            }
            Button { UIPasteboard.general.string = tab.url?.absoluteString; store.flash("Ссылка скопирована") } label: { Label("Копировать ссылку", systemImage: "link") }
        }
        Divider()
        Button(role: .destructive) { store.close(tab) } label: { Label("Закрыть вкладку", systemImage: "xmark") }
        Button { store.closeOthers(tab) } label: { Label("Закрыть другие вкладки", systemImage: "xmark.square") }
        Button { store.closeToRight(tab) } label: { Label("Закрыть вкладки справа", systemImage: "arrow.right.to.line") }
        Divider()
        Button { store.reopenClosed() } label: { Label("Открыть закрытую вкладку", systemImage: "arrow.uturn.backward") }
            .disabled(!store.canReopenClosed)
    }
}

// MARK: - Адресная строка
struct AddressBar: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: tab.isPrivate ? "eyeglasses" : (tab.url?.scheme == "https" && !tab.showsStartPage ? "lock.fill" : "magnifyingglass"))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(tab.isPrivate ? Color(hex: 0xC9A7FF) : Theme.muted)
                    TextField(placeholder, text: $text)
                        .focused($focused)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .keyboardType(.webSearch)
                        .submitLabel(.go)
                        .font(.system(size: 14))
                        .onSubmit {
                            store.navigate(text, in: tab)
                            focused = false
                        }
                    if focused && !text.isEmpty {
                        Button { text = "" } label: { Image(systemName: "xmark.circle.fill").foregroundColor(Theme.muted) }
                    } else if !tab.showsStartPage {
                        Button { tab.isLoading ? tab.webView.stopLoading() : tab.reload() } label: {
                            Image(systemName: tab.isLoading ? "xmark" : "arrow.clockwise").font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundColor(Theme.muted)
                    }
                }
                .padding(.horizontal, 14)
                .frame(height: 40)
                .background(Capsule().fill(Color(hex: 0x050506)))
                .overlay(Capsule().stroke(focused ? Color.white.opacity(0.35) : Theme.line2, lineWidth: 1))

                if !tab.showsStartPage && !focused {
                    Button { store.toggleBookmark(tab) } label: {
                        Image(systemName: store.isBookmarked(tab.url) ? "star.fill" : "star").font(.system(size: 16))
                    }
                    .foregroundColor(Theme.fg)
                    .frame(width: 34, height: 40)
                }
                if focused {
                    Button("Отмена") { focused = false; syncText() }
                        .font(.system(size: 14))
                        .foregroundColor(Theme.fg)
                }
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 6)
            ProgressBar(progress: tab.progress, visible: tab.isLoading)
        }
        .background(Theme.bgAlt.opacity(0.0001))
        .onAppear { syncText() }
        .onChange(of: tab.url) { _ in if !focused { syncText() } }
        .onChange(of: tab.id) { _ in syncText() }
        .onChange(of: focused) { f in
            if f { text = tab.showsStartPage ? "" : (tab.url?.absoluteString ?? "") } else { syncText() }
        }
    }

    private var placeholder: String {
        return "Искать в " + store.searchEngine.title + " или ввести адрес"
    }

    private func syncText() {
        text = tab.showsStartPage ? "" : (focused ? (tab.url?.absoluteString ?? "") : tab.displayHost)
    }
}

struct ProgressBar: View {
    let progress: Double
    let visible: Bool
    var body: some View {
        GeometryReader { g in
            Rectangle().fill(Theme.sheen)
                .frame(width: g.size.width * CGFloat(max(0.05, min(progress, 1))))
                .animation(.easeOut(duration: 0.25), value: progress)
        }
        .frame(height: 2)
        .opacity(visible ? 1 : 0)
        .animation(.easeOut(duration: 0.3), value: visible)
    }
}

// MARK: - Нижняя панель
struct BottomBar: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab

    var body: some View {
        HStack {
            barButton("chevron.left", enabled: tab.canGoBack) { tab.webView.goBack() }
            Spacer()
            barButton("chevron.right", enabled: tab.canGoForward) { tab.webView.goForward() }
            Spacer()
            Button { store.sheet = .tabs } label: {
                Text("\(store.tabs.count)")
                    .font(.system(size: 12, weight: .bold))
                    .frame(width: 24, height: 24)
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(Theme.fg, lineWidth: 1.6))
                    .frame(width: 44, height: 44)
            }
            .contextMenu {
                Button { store.newTab() } label: { Label("Новая вкладка", systemImage: "plus.square") }
                Button { store.newTab(isPrivate: true) } label: { Label("Новая приватная вкладка", systemImage: "eyeglasses") }
                Button(role: .destructive) { store.close(tab) } label: { Label("Закрыть вкладку", systemImage: "xmark") }
            }
            Spacer()
            Button { store.showMessenger.toggle() } label: {
                Image("EthicLogo").resizable().scaledToFit()
                    .frame(width: 24, height: 24)
                    .clipShape(RoundedRectangle(cornerRadius: 7))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(store.showMessenger ? Theme.fg : Color.clear, lineWidth: 1.5))
                    .frame(width: 44, height: 44)
            }
            Spacer()
            MainMenu(tab: tab)
        }
        .foregroundColor(Theme.fg)
        .padding(.horizontal, 18)
        .frame(height: 50)
        .background(Theme.bg.opacity(0.96))
        .overlay(Rectangle().fill(Theme.line).frame(height: 1), alignment: .top)
    }

    private func barButton(_ icon: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 18, weight: .semibold)).frame(width: 44, height: 44)
        }
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.35)
    }
}

struct MainMenu: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab

    var body: some View {
        Menu {
            Button { store.newTab() } label: { Label("Новая вкладка", systemImage: "plus.square") }
            Button { store.newTab(isPrivate: true) } label: { Label("Новая приватная вкладка", systemImage: "eyeglasses") }
            if store.hasPrivateTabs {
                Button(role: .destructive) { store.burnPrivate() } label: { Label("Огонь — сжечь приватные данные", systemImage: "flame") }
            }
            Divider()
            Button { store.sheet = .bookmarks } label: { Label("Закладки", systemImage: "star") }
            Button { store.sheet = .history } label: { Label("История", systemImage: "clock") }
            Button { store.sheet = .downloads } label: { Label("Загрузки", systemImage: "arrow.down.circle") }
            if !tab.showsStartPage {
                Divider()
                Button { store.toggleBookmark(tab) } label: {
                    Label(store.isBookmarked(tab.url) ? "Удалить из закладок" : "Добавить в закладки", systemImage: "star")
                }
                Button { store.togglePin(tab) } label: { Label(tab.isPinned ? "Открепить вкладку" : "Закрепить вкладку", systemImage: "pin") }
                    .disabled(tab.isPrivate)
                Button { share(tab.url) } label: { Label("Поделиться", systemImage: "square.and.arrow.up") }
                Button { requestDesktop(tab) } label: { Label("Версия для ПК", systemImage: "desktopcomputer") }
                Button { store.toggleSiteAllow(tab.url?.host) } label: {
                    Label(store.isSiteAllowed(tab.url?.host) ? "Включить блокировку на сайте" : "Отключить блокировку на сайте", systemImage: "shield.slash")
                }
            }
            Divider()
            Toggle(isOn: $store.adblockEnabled) { Label("Блокировка рекламы", systemImage: "shield.lefthalf.filled") }
            Button { store.sheet = .settings } label: { Label("Настройки", systemImage: "gearshape") }
        } label: {
            Image(systemName: "ellipsis.circle").font(.system(size: 20, weight: .regular)).frame(width: 44, height: 44)
        }
    }

    private func share(_ url: URL?) {
        guard let u = url, let top = UIApplication.topViewController else { return }
        let vc = UIActivityViewController(activityItems: [u], applicationActivities: nil)
        if let pop = vc.popoverPresentationController {
            pop.sourceView = top.view
            pop.sourceRect = CGRect(x: top.view.bounds.maxX - 40, y: top.view.bounds.maxY - 40, width: 1, height: 1)
        }
        top.present(vc, animated: true)
    }

    private func requestDesktop(_ tab: BrowserTab) {
        let prefs = WKWebpagePreferences()
        let desktop = tab.webView.configuration.defaultWebpagePreferences.preferredContentMode != .desktop
        tab.webView.configuration.defaultWebpagePreferences.preferredContentMode = desktop ? .desktop : .mobile
        _ = prefs
        tab.webView.reload()
        store.flash(desktop ? "Версия для ПК" : "Мобильная версия")
    }
}
