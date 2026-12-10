import SwiftUI
import UIKit

enum Theme {
    static let bg = Color(hex: 0x000000)
    static let bgElev = Color(hex: 0x0A0A0C)
    static let bgAlt = Color(hex: 0x111114)
    static let bgHi = Color(hex: 0x18181C)
    static let fg = Color(hex: 0xF5F5F7)
    static let muted = Color(hex: 0x86868B)
    static let mutedDim = Color(hex: 0x6E6E73)
    static let line = Color.white.opacity(0.09)
    static let line2 = Color.white.opacity(0.16)
    static let privateTint = Color(hex: 0x24182E)
    static let card = LinearGradient(colors: [Color(hex: 0x1E1E22).opacity(0.86), Color(hex: 0x121215).opacity(0.94)], startPoint: .top, endPoint: .bottom)
    static let sheen = LinearGradient(colors: [Color.white, Color(hex: 0xE4E4E7), Color(hex: 0x9CA3AF)], startPoint: .top, endPoint: .bottom)
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255.0,
                  green: Double((hex >> 8) & 0xFF) / 255.0,
                  blue: Double(hex & 0xFF) / 255.0,
                  opacity: 1.0)
    }
}

extension UIApplication {
    static var topViewController: UIViewController? {
        let scenes = shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap { $0.windows }
        var vc = (windows.first(where: { $0.isKeyWindow }) ?? windows.first)?.rootViewController
        while let presented = vc?.presentedViewController { vc = presented }
        return vc
    }
}

func faviconURL(for url: URL?) -> URL? {
    guard let host = url?.host, !host.isEmpty else { return nil }
    return URL(string: "https://icons.duckduckgo.com/ip3/\(host).ico")
}
