import SwiftUI
import Capacitor
import WebKit
import CoreLocation

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        RumboViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Pantalla principal de la app: la Rumbo web dentro de un WKWebView, con dos agregados nativos.
class RumboViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(RumboLoginPlugin())
        bridge?.registerPluginInstance(RumboTrackPlugin())
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: Self.geolocationShim, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }

    /// El GPS del navegador dentro de una app vuelve a pedir permiso cada vez que se abre.
    /// Este reemplazo de navigator.geolocation usa el GPS nativo (plugin Geolocation de Capacitor):
    /// el permiso se pide una sola vez y el rumbo es la trayectoria (course), no la brújula.
    static let geolocationShim = """
    (function () {
      var cap = window.Capacitor;
      if (!cap || !cap.nativeCallback || !navigator.geolocation) return;
      function pos(p) {
        var c = (p && p.coords) || {};
        var ok = function (v) { return typeof v === "number" && isFinite(v) && v >= 0 ? v : null; };
        return {
          timestamp: p.timestamp || Date.now(),
          coords: {
            latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy,
            altitude: c.altitude == null ? null : c.altitude,
            altitudeAccuracy: c.altitudeAccuracy == null ? null : c.altitudeAccuracy,
            speed: ok(c.speed), heading: ok(c.course)
          }
        };
      }
      function err(e) {
        var msg = (e && (e.message || e.errorMessage)) || "Error de GPS";
        var denied = /denied|restricted|permission/i.test(msg);
        return { code: denied ? 1 : 2, message: msg, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };
      }
      function opts(o) {
        o = o || {};
        return { enableHighAccuracy: o.enableHighAccuracy !== false, timeout: o.timeout || 20000, maximumAge: o.maximumAge || 0 };
      }
      var seq = 0, ids = {};
      var geo = {
        getCurrentPosition: function (ok, fail, o) {
          cap.nativePromise("Geolocation", "getCurrentPosition", opts(o))
            .then(function (p) { ok && ok(pos(p)); }, function (e) { fail && fail(err(e)); });
        },
        watchPosition: function (ok, fail, o) {
          var id = ++seq;
          ids[id] = cap.nativeCallback("Geolocation", "watchPosition", opts(o), function (p, e) {
            if (!(id in ids)) return;
            if (e) { fail && fail(err(e)); return; }
            if (p) ok && ok(pos(p));
          });
          return id;
        },
        clearWatch: function (id) {
          var cb = ids[id];
          delete ids[id];
          if (cb) cap.nativePromise("Geolocation", "clearWatch", { id: cb }).catch(function () {});
        }
      };
      try { Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true }); } catch (e) {}
    })();
    """
}

/// Rumbo pide usuario y contraseña (autenticación básica). WKWebView no muestra esa ventana por sí solo,
/// así que la mostramos aquí y guardamos los datos en el llavero del iPad para no volver a pedirlos.
@objc(RumboLoginPlugin)
class RumboLoginPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RumboLoginPlugin"
    let jsName = "RumboLogin"
    let pluginMethods: [CAPPluginMethod] = []

    private typealias Completion = (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    private var waiting: [Completion] = []

    override func handleWKWebViewURLAuthenticationChallenge(
        _ challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) -> Bool {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodHTTPBasic else { return false }

        let storage = URLCredentialStorage.shared
        if challenge.previousFailureCount == 0, let saved = storage.defaultCredential(for: space), saved.hasPassword {
            completionHandler(.useCredential, saved)
            return true
        }
        let wrong = challenge.previousFailureCount > 0
        if wrong, let saved = storage.defaultCredential(for: space) {
            storage.remove(saved, for: space)
        }

        waiting.append(completionHandler)
        if waiting.count > 1 { return true } // ya hay una ventana abierta: espera la misma respuesta
        DispatchQueue.main.async { self.ask(space: space, wrong: wrong) }
        return true
    }

    private func ask(space: URLProtectionSpace, wrong: Bool) {
        let alert = UIAlertController(
            title: "Entrar a Rumbo",
            message: wrong ? "Usuario o contraseña incorrectos. Inténtalo de nuevo." : "Escribe tu usuario y contraseña. Solo se piden una vez.",
            preferredStyle: .alert
        )
        alert.addTextField { f in
            f.placeholder = "Usuario"
            f.autocapitalizationType = .none
            f.autocorrectionType = .no
            f.textContentType = .username
        }
        alert.addTextField { f in
            f.placeholder = "Contraseña"
            f.isSecureTextEntry = true
            f.textContentType = .password
        }
        alert.addAction(UIAlertAction(title: "Entrar", style: .default) { _ in
            let user = alert.textFields?[0].text?.trimmingCharacters(in: .whitespaces) ?? ""
            let pass = alert.textFields?[1].text ?? ""
            let cred = URLCredential(user: user, password: pass, persistence: .permanent)
            URLCredentialStorage.shared.setDefaultCredential(cred, for: space)
            let pending = self.waiting
            self.waiting = []
            pending.forEach { $0(.useCredential, cred) }
        })
        guard let vc = bridge?.viewController else {
            let pending = waiting
            waiting = []
            pending.forEach { $0(.performDefaultHandling, nil) }
            return
        }
        var top: UIViewController = vc
        while let shown = top.presentedViewController { top = shown }
        top.present(alert, animated: true)
    }
}

/// Grabación de la traza GPS que sigue funcionando con la pantalla bloqueada o con otra app abierta.
/// Con la app en segundo plano iOS congela la página web, así que los puntos se guardan aquí (en memoria y
/// en un archivo, por si iOS cierra la app) y la web los recoge con drain() cuando vuelve a estar visible.
/// Mientras graba, iOS muestra el indicador azul de ubicación en la barra de estado.
@objc(RumboTrackPlugin)
class RumboTrackPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    let identifier = "RumboTrackPlugin"
    let jsName = "RumboTrack"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private var manager: CLLocationManager?
    private let queue = DispatchQueue(label: "cl.rumbo.track")
    /// [lon, lat, altFt o null, tiempo en ms, precisión en m]
    private var points: [[Any]] = []
    private var unsaved = 0

    private lazy var fileURL: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("rumbo-track.json")
    }()

    override func load() {
        // Puntos que quedaron guardados si iOS cerró la app en medio de una grabación.
        queue.sync {
            if let data = try? Data(contentsOf: fileURL),
               let saved = try? JSONSerialization.jsonObject(with: data) as? [[Any]] {
                points = saved
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let m = self.manager ?? CLLocationManager()
            self.manager = m
            m.delegate = self
            m.desiredAccuracy = kCLLocationAccuracyBestForNavigation
            m.distanceFilter = kCLDistanceFilterNone
            m.activityType = .airborne
            m.pausesLocationUpdatesAutomatically = false
            if m.authorizationStatus == .notDetermined { m.requestWhenInUseAuthorization() }
            m.allowsBackgroundLocationUpdates = true
            m.showsBackgroundLocationIndicator = true
            m.startUpdatingLocation()
            call.resolve()
        }
    }

    @objc func drain(_ call: CAPPluginCall) {
        call.resolve(["points": takeAll()])
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let m = self.manager {
                m.stopUpdatingLocation()
                m.allowsBackgroundLocationUpdates = false
            }
            call.resolve(["points": self.takeAll()])
        }
    }

    private func takeAll() -> [[Any]] {
        queue.sync {
            let out = points
            points = []
            unsaved = 0
            try? FileManager.default.removeItem(at: fileURL)
            return out
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        queue.async {
            for l in locations where l.horizontalAccuracy >= 0 {
                let alt: Any = l.verticalAccuracy >= 0 ? l.altitude * 3.28084 : NSNull()
                self.points.append([
                    l.coordinate.longitude, l.coordinate.latitude, alt,
                    (l.timestamp.timeIntervalSince1970 * 1000).rounded(), l.horizontalAccuracy,
                ])
                self.unsaved += 1
            }
            if self.unsaved >= 30 {
                self.unsaved = 0
                if let data = try? JSONSerialization.data(withJSONObject: self.points) {
                    try? data.write(to: self.fileURL, options: .atomic)
                }
            }
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
