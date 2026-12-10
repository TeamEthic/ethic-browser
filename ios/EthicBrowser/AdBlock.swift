import Foundation
import WebKit

/// Встроенный блокировщик рекламы и трекеров (аналог Ghostery в десктопе) на базе WKContentRuleList.
final class AdBlocker {
    /// Учебные платформы, которые ломаются от блокировки — как BUILTIN_ALLOW в десктопе
    static let builtinAllow = ["foxford.ru", "foxford.io", "ngcdn.ru", "ethicmessenger.duckdns.org"]

    static let domains: [String] = [
        "2o7.net",
        "33across.com",
        "ad-maven.com",
        "ad.mail.ru",
        "adblade.com",
        "adcash.com",
        "adcolony.com",
        "adform.net",
        "adfox.ru",
        "adhigh.net",
        "adition.com",
        "adjust.com",
        "admaven.com",
        "admob.com",
        "adnxs.com",
        "adriver.ru",
        "ads-twitter.com",
        "ads.adfox.ru",
        "ads.linkedin.com",
        "ads.tiktok.com",
        "ads.twitter.com",
        "adsafeprotected.com",
        "adservice.google.com",
        "adsrvr.org",
        "adsterra.com",
        "advertising.com",
        "amazon-adsystem.com",
        "amplitude.com",
        "an.yandex.ru",
        "analytics.tiktok.com",
        "analytics.twitter.com",
        "app-measurement.com",
        "applovin.com",
        "appsflyer.com",
        "begun.ru",
        "betweendigital.com",
        "bidswitch.net",
        "bluekai.com",
        "branch.io",
        "buzzoola.com",
        "casalemedia.com",
        "chartbeat.com",
        "chartbeat.net",
        "chartboost.com",
        "clarity.ms",
        "clickadu.com",
        "connect.facebook.net",
        "content.ad",
        "contextweb.com",
        "counter.yadro.ru",
        "crazyegg.com",
        "criteo.com",
        "criteo.net",
        "demdex.net",
        "directadvert.ru",
        "doubleclick.net",
        "doubleverify.com",
        "everesttech.net",
        "exoclick.com",
        "eyeota.net",
        "facebook.net",
        "flashtalking.com",
        "fullstory.com",
        "google-analytics.com",
        "googleadservices.com",
        "googlesyndication.com",
        "googletagmanager.com",
        "googletagservices.com",
        "gumgum.com",
        "hilltopads.net",
        "hotjar.com",
        "indexww.com",
        "inmobi.com",
        "juicyads.com",
        "kochava.com",
        "krxd.net",
        "ligatus.com",
        "lijit.com",
        "luckyorange.com",
        "marketgid.com",
        "mc.yandex.ru",
        "media.net",
        "mediatoday.ru",
        "mgid.com",
        "mixpanel.com",
        "moatads.com",
        "mopub.com",
        "mouseflow.com",
        "nativo.com",
        "newrelic.com",
        "nr-data.net",
        "omtrdc.net",
        "onclickads.net",
        "onclkds.com",
        "onesignal.com",
        "openx.net",
        "otm-r.com",
        "outbrain.com",
        "pagead2.googlesyndication.com",
        "pixel.facebook.com",
        "plista.com",
        "popads.net",
        "popcash.net",
        "propellerads.com",
        "propellerclick.com",
        "pubmatic.com",
        "pushwoosh.com",
        "px.ads.linkedin.com",
        "quantserve.com",
        "r.mail.ru",
        "relap.io",
        "revcontent.com",
        "rubiconproject.com",
        "scorecardresearch.com",
        "segment.com",
        "segment.io",
        "sendpulse.com",
        "serving-sys.com",
        "sharethrough.com",
        "sizmek.com",
        "smaato.net",
        "smartadserver.com",
        "soloway.ru",
        "sovrn.com",
        "spotxchange.com",
        "springserve.com",
        "startapp.com",
        "static.ads-twitter.com",
        "stickyadstv.com",
        "taboola.com",
        "teads.tv",
        "tns-counter.ru",
        "top-fwz1.mail.ru",
        "top.mail.ru",
        "trafficjunky.net",
        "triplelift.com",
        "unityads.unity3d.com",
        "vungle.com",
        "yandexadexchange.net",
        "yieldlab.net",
        "yieldmo.com",
        "zedo.com",
        "zemanta.com",
    ]

    static let cosmeticSelectors = [
        ".adsbygoogle", "ins.adsbygoogle", "[id^='google_ads_iframe']", "[id^='div-gpt-ad']", ".ad-banner", ".ad-container",
        ".ad-slot", ".advertisement", ".adsbox", ".banner-ad", ".taboola", "[id^='taboola-']", ".OUTBRAIN", ".mgid", "[id^='yandex_rtb']",
        "[id^='adfox_']", ".trc_rbox_container", ".sponsored-content"
    ]

    static func rulesJSON(allowlist: [String]) -> String {
        let unless = (builtinAllow + allowlist).map { "*" + $0 }
        var rules: [[String: Any]] = []
        for d in domains {
            let escaped = d.replacingOccurrences(of: ".", with: "\\.")
            rules.append([
                "trigger": ["url-filter": "^https?://([^/]+\\.)?" + escaped + "[/:]", "unless-domain": unless] as [String: Any],
                "action": ["type": "block"]
            ])
        }
        rules.append([
            "trigger": ["url-filter": ".*", "unless-domain": unless] as [String: Any],
            "action": ["type": "css-display-none", "selector": cosmeticSelectors.joined(separator: ", ")]
        ])
        let data = (try? JSONSerialization.data(withJSONObject: rules, options: [])) ?? Data("[]".utf8)
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    static func compile(allowlist: [String], completion: @escaping (WKContentRuleList?) -> Void) {
        let json = rulesJSON(allowlist: allowlist)
        let identifier = "ethic-adblock"
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: identifier, encodedContentRuleList: json) { list, error in
            if let error = error { print("adblock compile failed: \(error)") }
            DispatchQueue.main.async { completion(list) }
        }
    }
}
