import SwiftUI
import AVFoundation

@main
struct EthicBrowserApp: App {
    @StateObject private var store = BrowserStore()

    init() {
        // Звук сайтов/звонков продолжает играть, когда приложение свернуто
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
                .preferredColorScheme(.dark)
                .tint(Theme.fg)
                .onOpenURL { url in store.handleIncoming(url) }
        }
    }
}
