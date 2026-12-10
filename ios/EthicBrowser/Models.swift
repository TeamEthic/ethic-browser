import Foundation

struct SavedPage: Codable, Identifiable, Hashable {
    var id = UUID()
    var title: String
    var url: String
    var date = Date()
}

struct SessionTab: Codable {
    var url: String
    var title: String
    var pinned: Bool
}

struct ClosedTab {
    var url: URL?
    var title: String
    var isPrivate: Bool
    var index: Int
}

enum SearchEngine: String, CaseIterable, Codable, Identifiable {
    case duckduckgo, google, yandex, bing

    var id: String { rawValue }

    var title: String {
        switch self {
        case .duckduckgo: return "DuckDuckGo"
        case .google: return "Google"
        case .yandex: return "Яндекс"
        case .bing: return "Bing"
        }
    }

    func searchURL(_ query: String) -> URL? {
        var comps: URLComponents
        switch self {
        case .duckduckgo: comps = URLComponents(string: "https://duckduckgo.com/")!
        case .google: comps = URLComponents(string: "https://www.google.com/search")!
        case .yandex: comps = URLComponents(string: "https://yandex.ru/search/")!
        case .bing: comps = URLComponents(string: "https://www.bing.com/search")!
        }
        comps.queryItems = [URLQueryItem(name: (self == .yandex ? "text" : "q"), value: query)]
        return comps.url
    }
}

enum BrowserSheet: String, Identifiable {
    case tabs, history, bookmarks, settings, downloads
    var id: String { rawValue }
}
