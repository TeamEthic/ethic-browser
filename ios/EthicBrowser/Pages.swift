import SwiftUI
import UIKit

// MARK: - Стартовая страница (как newtab.html десктопа)
struct StartPage: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab
    @State private var query = ""
    @State private var float = false

    private let columns = [GridItem(.adaptive(minimum: 76, maximum: 110), spacing: 12)]

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 50)
                Image("EthicLogo")
                    .resizable().scaledToFit()
                    .frame(width: 88, height: 88)
                    .clipShape(RoundedRectangle(cornerRadius: 22))
                    .shadow(color: .white.opacity(0.15), radius: 30)
                    .offset(y: float ? -6 : 0)
                    .rotationEffect(.degrees(float ? -3 : 0))
                    .animation(.easeInOut(duration: 3).repeatForever(autoreverses: true), value: float)
                Text("Ethic Browser")
                    .font(.system(size: 36, weight: .heavy))
                    .tracking(-1.2)
                    .foregroundStyle(Theme.sheen)
                    .padding(.top, 10)
                Text(tab.isPrivate ? "Приватная вкладка" : "Быстрый и удобный")
                    .font(.system(size: 15))
                    .foregroundColor(Theme.muted)
                    .padding(.bottom, 26)

                HStack {
                    TextField("Искать в " + store.searchEngine.title + " или ввести адрес", text: $query)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .keyboardType(.webSearch)
                        .submitLabel(.go)
                        .onSubmit(go)
                    Button(action: go) {
                        Image(systemName: "arrow.right").font(.system(size: 15, weight: .bold))
                            .foregroundColor(.black)
                            .frame(width: 40, height: 40)
                            .background(Circle().fill(Theme.fg))
                    }
                }
                .padding(.leading, 22).padding(.trailing, 7)
                .frame(height: 54)
                .background(Capsule().fill(Theme.bgElev))
                .overlay(Capsule().stroke(Theme.line2, lineWidth: 1))
                .shadow(color: .black.opacity(0.55), radius: 22, y: 14)
                .padding(.horizontal, 22)

                if tab.isPrivate {
                    Text("Приватная вкладка: история, cookies и данные сайтов не сохраняются и сгорают при закрытии всех приватных вкладок или по кнопке «Огонь».")
                        .font(.system(size: 13))
                        .foregroundColor(Theme.muted)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 30)
                        .padding(.top, 18)
                } else if !store.bookmarks.isEmpty {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(store.bookmarks.prefix(12)) { b in
                            Button { if let u = URL(string: b.url) { tab.load(u) } } label: {
                                VStack(spacing: 8) {
                                    Favicon(url: URL(string: b.url), size: 28)
                                    Text(b.title).font(.system(size: 11.5)).lineLimit(1).foregroundColor(Color(hex: 0xD4D4D8))
                                }
                                .padding(.vertical, 14).padding(.horizontal, 6)
                                .frame(maxWidth: .infinity)
                                .background(RoundedRectangle(cornerRadius: 18).fill(Theme.card))
                                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
                            }
                        }
                    }
                    .padding(.horizontal, 22)
                    .padding(.top, 30)
                }
                Spacer(minLength: 40)
            }
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .background(
            RadialGradient(colors: [tab.isPrivate ? Theme.privateTint : Color(hex: 0x1A1A1F), .black], center: .top, startRadius: 0, endRadius: 520)
                .ignoresSafeArea()
        )
        .onAppear { float = true }
    }

    private func go() {
        store.navigate(query, in: tab)
        query = ""
    }
}

// MARK: - Обзор вкладок
struct TabsOverview: View {
    @EnvironmentObject var store: BrowserStore
    @Environment(\.dismiss) private var dismiss
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        NavigationStack {
            ScrollView {
                if !store.pinnedTabs.isEmpty {
                    section("Закреплённые", store.pinnedTabs)
                }
                section("Вкладки", store.tabs.filter { !$0.isPinned && !$0.isPrivate })
                let priv = store.tabs.filter { $0.isPrivate }
                if !priv.isEmpty { section("Приватные", priv) }
            }
            .background(Theme.bg)
            .navigationTitle("Вкладки")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Menu {
                        Button { store.newTab(); dismiss() } label: { Label("Новая вкладка", systemImage: "plus.square") }
                        Button { store.newTab(isPrivate: true); dismiss() } label: { Label("Новая приватная вкладка", systemImage: "eyeglasses") }
                        if store.canReopenClosed {
                            Button { store.reopenClosed(); dismiss() } label: { Label("Открыть закрытую вкладку", systemImage: "arrow.uturn.backward") }
                        }
                        if store.hasPrivateTabs {
                            Button(role: .destructive) { store.burnPrivate() } label: { Label("Огонь", systemImage: "flame") }
                        }
                    } label: { Image(systemName: "plus") }
                }
                ToolbarItem(placement: .navigationBarTrailing) { Button("Готово") { dismiss() } }
            }
        }
    }

    @ViewBuilder
    private func section(_ title: String, _ list: [BrowserTab]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased())
                .font(.system(size: 11, weight: .bold)).tracking(0.8)
                .foregroundColor(Theme.muted)
                .padding(.horizontal, 16).padding(.top, 14)
            LazyVGrid(columns: columns, spacing: 12) {
                ForEach(list) { t in
                    TabCard(tab: t, active: t.id == store.activeTab?.id) {
                        store.select(t); dismiss()
                    }
                }
            }
            .padding(.horizontal, 14)
        }
    }
}

struct TabCard: View {
    @EnvironmentObject var store: BrowserStore
    @ObservedObject var tab: BrowserTab
    let active: Bool
    let onOpen: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Favicon(url: tab.showsStartPage ? nil : tab.url, size: 16, isPrivate: tab.isPrivate)
                Text(tab.showsStartPage ? "Новая вкладка" : tab.title).font(.system(size: 13, weight: .semibold)).lineLimit(1)
                Spacer(minLength: 0)
                if tab.isPinned { Image(systemName: "pin.fill").font(.system(size: 10)).foregroundColor(Theme.muted) }
                Button { withAnimation { store.close(tab) } } label: {
                    Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).frame(width: 24, height: 24)
                }
                .foregroundColor(Theme.muted)
            }
            Text(tab.showsStartPage ? "Стартовая страница" : tab.displayHost)
                .font(.system(size: 11.5)).foregroundColor(Theme.muted).lineLimit(1)
        }
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: 74, alignment: .topLeading)
        .background(RoundedRectangle(cornerRadius: 18).fill(tab.isPrivate ? AnyShapeStyle(Color(hex: 0x24182E)) : AnyShapeStyle(Theme.card)))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(active ? Theme.fg : Theme.line, lineWidth: active ? 1.5 : 1))
        .contentShape(RoundedRectangle(cornerRadius: 18))
        .onTapGesture(perform: onOpen)
        .contextMenu { TabMenu(tab: tab) }
    }
}

// MARK: - История
struct HistoryView: View {
    @EnvironmentObject var store: BrowserStore
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var confirmClear = false

    private var filtered: [SavedPage] {
        if search.isEmpty { return store.history }
        let q = search.lowercased()
        return store.history.filter { $0.title.lowercased().contains(q) || $0.url.lowercased().contains(q) }
    }

    private var groups: [(String, [SavedPage])] {
        let cal = Calendar.current
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "ru_RU")
        fmt.dateFormat = "d MMMM"
        var order: [String] = []
        var map: [String: [SavedPage]] = [:]
        for p in filtered {
            let key = cal.isDateInToday(p.date) ? "Сегодня" : (cal.isDateInYesterday(p.date) ? "Вчера" : fmt.string(from: p.date))
            if map[key] == nil { order.append(key); map[key] = [] }
            map[key]?.append(p)
        }
        return order.map { ($0, map[$0] ?? []) }
    }

    var body: some View {
        NavigationStack {
            List {
                if filtered.isEmpty {
                    Text(store.history.isEmpty ? "История пуста" : "Ничего не найдено").foregroundColor(Theme.muted)
                }
                ForEach(groups, id: \.0) { g in
                    Section(g.0) {
                        ForEach(g.1) { p in
                            PageRow(page: p, showTime: true) { open(p, newTab: false) }
                                .contextMenu {
                                    Button { open(p, newTab: true) } label: { Label("Открыть в новой вкладке", systemImage: "plus.square") }
                                    Button { UIPasteboard.general.string = p.url } label: { Label("Копировать ссылку", systemImage: "link") }
                                    Button(role: .destructive) { store.removeHistory([p.id]) } label: { Label("Удалить", systemImage: "trash") }
                                }
                                .swipeActions { Button(role: .destructive) { store.removeHistory([p.id]) } label: { Label("Удалить", systemImage: "trash") } }
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .searchable(text: $search, prompt: "Поиск по истории")
            .navigationTitle("История")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Очистить", role: .destructive) { confirmClear = true }.disabled(store.history.isEmpty)
                }
                ToolbarItem(placement: .navigationBarTrailing) { Button("Готово") { dismiss() } }
            }
            .confirmationDialog("Очистить всю историю?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Очистить историю", role: .destructive) { store.clearHistory() }
            }
        }
    }

    private func open(_ p: SavedPage, newTab: Bool) {
        if let u = URL(string: p.url) { store.open(u, newTab: newTab) }
        dismiss()
    }
}

// MARK: - Закладки
struct BookmarksView: View {
    @EnvironmentObject var store: BrowserStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if store.bookmarks.isEmpty {
                    Text("Закладок пока нет. Нажмите ☆ в адресной строке, чтобы добавить.").foregroundColor(Theme.muted)
                }
                ForEach(store.bookmarks) { b in
                    PageRow(page: b, showTime: false) { open(b, newTab: false) }
                        .contextMenu {
                            Button { open(b, newTab: true) } label: { Label("Открыть в новой вкладке", systemImage: "plus.square") }
                            Button { if let u = URL(string: b.url) { store.newTab(url: u, isPrivate: true) }; dismiss() } label: { Label("Открыть в приватной вкладке", systemImage: "eyeglasses") }
                            Button { UIPasteboard.general.string = b.url } label: { Label("Копировать ссылку", systemImage: "link") }
                            Button(role: .destructive) { store.removeBookmarks([b.id]) } label: { Label("Удалить", systemImage: "trash") }
                        }
                }
                .onDelete { idx in store.removeBookmarks(Set(idx.map { store.bookmarks[$0].id })) }
                .onMove { from, to in store.moveBookmarks(from: from, to: to) }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle("Закладки")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) { EditButton() }
                ToolbarItem(placement: .navigationBarTrailing) { Button("Готово") { dismiss() } }
            }
        }
    }

    private func open(_ p: SavedPage, newTab: Bool) {
        if let u = URL(string: p.url) { store.open(u, newTab: newTab) }
        dismiss()
    }
}

struct PageRow: View {
    let page: SavedPage
    let showTime: Bool
    let action: () -> Void

    private static let timeFmt: DateFormatter = {
        let f = DateFormatter(); f.dateFormat = "HH:mm"; return f
    }()

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if showTime {
                    Text(PageRow.timeFmt.string(from: page.date)).font(.system(size: 12)).foregroundColor(Theme.mutedDim).frame(width: 42, alignment: .leading)
                }
                Favicon(url: URL(string: page.url), size: 18)
                VStack(alignment: .leading, spacing: 2) {
                    Text(page.title).font(.system(size: 14)).lineLimit(1).foregroundColor(Theme.fg)
                    Text(page.url).font(.system(size: 12)).lineLimit(1).foregroundColor(Theme.muted)
                }
            }
        }
        .listRowBackground(Theme.bgAlt)
    }
}

// MARK: - Загрузки
struct DownloadsView: View {
    @ObservedObject var downloads: DownloadManager
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if downloads.items.isEmpty {
                    Text("Загрузок нет. Скачанные файлы сохраняются в «Файлы» → «На iPhone» → Ethic Browser → Downloads.").foregroundColor(Theme.muted)
                }
                ForEach(downloads.items) { d in
                    Button { if let u = d.fileURL, d.finished { downloads.share(u) } } label: {
                        HStack {
                            Image(systemName: d.failed ? "exclamationmark.triangle" : (d.finished ? "doc" : "arrow.down.circle"))
                            Text(d.filename).lineLimit(1)
                            Spacer()
                            if !d.finished && !d.failed { ProgressView() }
                        }
                        .foregroundColor(Theme.fg)
                    }
                    .listRowBackground(Theme.bgAlt)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle("Загрузки")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .navigationBarTrailing) { Button("Готово") { dismiss() } } }
        }
    }
}

// MARK: - Настройки
struct SettingsView: View {
    @EnvironmentObject var store: BrowserStore
    @Environment(\.dismiss) private var dismiss
    @State private var newHost = ""
    @State private var confirmClear = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Поиск") {
                    Picker("Поисковик", selection: $store.searchEngine) {
                        ForEach(SearchEngine.allCases) { e in Text(e.title).tag(e) }
                    }
                }
                Section {
                    Toggle("Блокировка рекламы и трекеров", isOn: $store.adblockEnabled)
                    ForEach(store.allowlist, id: \.self) { h in Text(h) }
                        .onDelete { idx in store.allowlist.remove(atOffsets: idx) }
                    HStack {
                        TextField("Сайт без блокировки (example.com)", text: $newHost)
                            .textInputAutocapitalization(.never).autocorrectionDisabled(true).keyboardType(.URL)
                        Button("Добавить") {
                            let h = newHost.trimmingCharacters(in: .whitespaces).lowercased()
                            if !h.isEmpty && !store.allowlist.contains(h) { store.allowlist.append(h) }
                            newHost = ""
                        }
                    }
                } header: { Text("Блокировщик") } footer: { Text("Фоксфорд и Ethic Messenger никогда не фильтруются.") }
                Section("Ethic Messenger") {
                    Button("Открыть боковую панель") { dismiss(); store.showMessenger = true }
                    Button("Открыть во вкладке") { store.newTab(url: BrowserStore.messengerURL); dismiss() }
                }
                Section("Данные") {
                    Button("Очистить историю", role: .destructive) { store.clearHistory() }
                    Button("Очистить cookies и данные сайтов", role: .destructive) { confirmClear = true }
                }
                Section("О программе") {
                    HStack {
                        Text("Ethic Browser для iOS")
                        Spacer()
                        Text((Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0.0").foregroundColor(Theme.muted)
                    }
                    Link("GitHub", destination: URL(string: "https://github.com/TeamEthic/ethic-browser")!)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle("Настройки")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .navigationBarTrailing) { Button("Готово") { dismiss() } } }
            .confirmationDialog("Выйти из всех сайтов и удалить их данные?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Очистить", role: .destructive) { store.clearAllWebsiteData() }
            }
        }
    }
}
