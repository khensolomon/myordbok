// A web page in Apple's sign-in sheet (ASWebAuthenticationSession), over
// the app: the reader signs in without leaving MyOrdbok, and the sheet
// shares Safari's sign-ins (Google, Apple, GitHub already signed in stay so).
//
// open resolves when the sheet closes: on an address with the callback
// scheme (myordbok://…, the website's way to end it), or closed by the
// reader or by close (the app saw the sign-in finish on its own).
//
// The same plugin, being the iOS one with a hand on the web view, also
// tells the page what of the screen the system keeps (reportRegions): the
// fold of an iPhone Duo, for app/core/fold-page.js.
import AuthenticationServices
import Tauri
import UIKit
import WebKit

class OpenArgs: Decodable {
    let url: String
    let callbackScheme: String
}

/// A clear view over the web view, its size, that touches pass through. It
/// asks UIKit for the reserved regions in its own layout passes, which is
/// where UIKit notes the asking and runs the pass again when they change.
private final class RegionWatch: UIView {
    var changed: (() -> Void)?

    override func layoutSubviews() {
        super.layoutSubviews()
        changed?()
    }

    override func updateConstraints() {
        changed?()
        super.updateConstraints()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        changed?()
    }
}

class WebSheetPlugin: Plugin, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private var loadingWatch: NSKeyValueObservation?
    private var regionsSent = ""

    override func load(webview: WKWebView) {
        DispatchQueue.main.async {
            self.reportRegions(webview)
        }
    }

    /// What of the screen the system keeps for itself, told to the page: a
    /// camera or the system's own controls over part of it (an occlusion),
    /// and a fold across it (a division). A web view is given none of this
    /// itself, so the page hears it as an event (app/core/fold-page.js):
    ///
    ///   myordbok:regions  { width, height,
    ///                       occlusions: [{ x, y, width, height, active }],
    ///                       divisions:  [{ x, y, width, height, active }] }
    ///
    /// in the web view's points, which are the page's CSS pixels. Sent when
    /// the regions or the view's size change, and again when a page has
    /// loaded (it was not there to hear the last). Before iOS 27.1 there is
    /// nothing to ask, and nothing is sent.
    private func reportRegions(_ webview: WKWebView) {
        guard #available(iOS 27.1, *) else { return }
        let watch = RegionWatch(frame: webview.bounds)
        watch.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        watch.isUserInteractionEnabled = false
        watch.backgroundColor = .clear
        webview.addSubview(watch)
        let send: (Bool) -> Void = { [weak self, weak webview, weak watch] again in
            guard let self = self, let webview = webview, let watch = watch else { return }
            let list: ([UIView.ReservedRegion]) -> [[String: Any]] = { regions in
                regions.map { region in
                    ["x": region.frame.minX, "y": region.frame.minY, "width": region.frame.width, "height": region.frame.height, "active": region.isActive]
                }
            }
            let detail: [String: Any] = [
                "width": watch.bounds.width,
                "height": watch.bounds.height,
                "occlusions": list(watch.reservedRegions(kind: .occlusion, options: .includeInactive)),
                "divisions": list(watch.reservedRegions(kind: .division, options: .includeInactive)),
            ]
            guard let data = try? JSONSerialization.data(withJSONObject: detail, options: [.sortedKeys]),
                  let json = String(data: data, encoding: .utf8) else { return }
            if !again && json == self.regionsSent { return }
            self.regionsSent = json
            webview.evaluateJavaScript("window.dispatchEvent(new CustomEvent('myordbok:regions',{detail:\(json)}))", completionHandler: nil)
        }
        watch.changed = { send(false) }
        loadingWatch = webview.observe(\.isLoading, options: [.new]) { view, _ in
            // The page's own scripts run a little after the load ends.
            if !view.isLoading {
                for delay in [0.3, 1.5, 4.0] { DispatchQueue.main.asyncAfter(deadline: .now() + delay) { send(true) } }
            }
        }
        watch.setNeedsUpdateConstraints()
        send(true)
    }

    @objc public func open(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(OpenArgs.self)
        guard let url = URL(string: args.url), url.scheme == "https" else {
            invoke.reject("Not an https address: \(args.url)")
            return
        }
        DispatchQueue.main.async {
            self.session?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: args.callbackScheme) { callback, error in
                self.session = nil
                if let callback = callback {
                    let result: JsonObject = ["closed": "callback", "url": callback.absoluteString]
                    invoke.resolve(result)
                } else if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    let result: JsonObject = ["closed": "cancelled"]
                    invoke.resolve(result)
                } else {
                    invoke.reject(error?.localizedDescription ?? "The sign-in sheet closed unexpectedly")
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                self.session = nil
                invoke.reject("The sign-in sheet could not open")
            }
        }
    }

    @objc public func close(_ invoke: Invoke) {
        DispatchQueue.main.async {
            self.session?.cancel()
            self.session = nil
            invoke.resolve()
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        if let window = self.manager.viewController?.view.window { return window }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}

// Public: a release build keeps it (an internal one is dropped, as the iap
// plugin's was).
@_cdecl("init_plugin_web_sheet")
public func initPlugin() -> Plugin {
    return WebSheetPlugin()
}
