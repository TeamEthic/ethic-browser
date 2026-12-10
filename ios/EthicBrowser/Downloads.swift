import Foundation
import WebKit
import UIKit

struct DownloadItem: Identifiable, Hashable {
    let id = UUID()
    var filename: String
    var fileURL: URL?
    var finished = false
    var failed = false
}

final class DownloadManager: NSObject, ObservableObject, WKDownloadDelegate {
    @Published var items: [DownloadItem] = []
    private var map: [ObjectIdentifier: UUID] = [:]

    static var folder: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = docs.appendingPathComponent("Downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = suggestedFilename.isEmpty ? "download" : suggestedFilename
        var dest = DownloadManager.folder.appendingPathComponent(name)
        var n = 1
        let base = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        while FileManager.default.fileExists(atPath: dest.path) {
            dest = DownloadManager.folder.appendingPathComponent(ext.isEmpty ? "\(base) (\(n))" : "\(base) (\(n)).\(ext)")
            n += 1
        }
        let item = DownloadItem(filename: dest.lastPathComponent, fileURL: dest)
        DispatchQueue.main.async {
            self.items.insert(item, at: 0)
            self.map[ObjectIdentifier(download)] = item.id
        }
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        DispatchQueue.main.async {
            guard let id = self.map[ObjectIdentifier(download)], let i = self.items.firstIndex(where: { $0.id == id }) else { return }
            self.items[i].finished = true
            if let url = self.items[i].fileURL { self.share(url) }
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        DispatchQueue.main.async {
            guard let id = self.map[ObjectIdentifier(download)], let i = self.items.firstIndex(where: { $0.id == id }) else { return }
            self.items[i].failed = true
        }
    }

    func share(_ url: URL) {
        guard let top = UIApplication.topViewController else { return }
        let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = vc.popoverPresentationController {
            pop.sourceView = top.view
            pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 40, width: 1, height: 1)
        }
        top.present(vc, animated: true)
    }
}
