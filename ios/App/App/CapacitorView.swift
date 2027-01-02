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

/// Pantalla principal de la app: la FlyWithFer web dentro de un WKWebView, con dos agregados nativos.
class RumboViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(RumboLoginPlugin())
        let track = RumboTrackPlugin()
        bridge?.registerPluginInstance(track)
        let link = RumboLinkPlugin()
        link.track = track
        bridge?.registerPluginInstance(link)
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: Self.geolocationShim, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }

    /// El GPS del navegador dentro de una app vuelve a pedir permiso cada vez que se abre.
    /// Este reemplazo de navigator.geolocation usa el GPS nativo (plugin Geolocation de Capacitor para una
    /// posición suelta, y RumboTrack para el seguimiento continuo):
    /// el permiso se pide una sola vez y el rumbo es la trayectoria (course), no la brújula.
    static let geolocationShim = """
    (function () {
      // Le dice a la web qué trae esta versión de la app (las anteriores no tienen el enlace con el iPhone).
      window.RumboNative = { link: 1 };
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
        // El seguimiento continuo usa el GPS propio de FlyWithFer (RumboTrack.watch): configurado para avión,
        // sin pausas automáticas de iOS y sin tiempo límite que corte el seguimiento si tarda en haber señal.
        watchPosition: function (ok, fail, o) {
          var id = ++seq;
          ids[id] = cap.nativeCallback("RumboTrack", "watch", {}, function (p, e) {
            if (!(id in ids)) return;
            if (e) { fail && fail(err(e)); return; }
            if (p) ok && ok(pos(p));
          });
          return id;
        },
        clearWatch: function (id) {
          var cb = ids[id];
          delete ids[id];
          if (cb) cap.nativePromise("RumboTrack", "clearWatch", { id: cb }).catch(function () {});
        }
      };
      try { Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true }); } catch (e) {}
    })();
    """
}

/// FlyWithFer pide usuario y contraseña (autenticación básica). WKWebView no muestra esa ventana por sí solo,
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
            title: "Entrar a FlyWithFer",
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

/// GPS nativo de FlyWithFer, para dos cosas:
/// - watch/clearWatch: la posición en vivo para el mapa. Reemplaza al plugin Geolocation de Capacitor, que
///   cortaba el seguimiento para siempre si la primera posición tardaba más de 20 s (por ejemplo dentro de
///   un hangar) y dejaba que iOS pausara el GPS por su cuenta.
/// - start/drain/stop: grabación de la traza que sigue funcionando con la pantalla bloqueada o con otra app
///   abierta. Con la app en segundo plano iOS congela la página web, así que los puntos se guardan aquí (en
///   memoria y en un archivo, por si iOS cierra la app) y la web los recoge con drain() al volver a verla.
///   Mientras graba, iOS muestra el indicador azul de ubicación en la barra de estado.
@objc(RumboTrackPlugin)
class RumboTrackPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    let identifier = "RumboTrackPlugin"
    let jsName = "RumboTrack"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "watch", returnType: CAPPluginReturnCallback),
        CAPPluginMethod(name: "clearWatch", returnType: CAPPluginReturnPromise),
    ]

    private var manager: CLLocationManager?
    private let queue = DispatchQueue(label: "cl.rumbo.track")
    /// [lon, lat, altFt o null, tiempo en ms, precisión en m]
    private var points: [[Any]] = []
    private var unsaved = 0
    /// Solo se tocan en el hilo principal.
    private var recordingOn = false
    private var watchers: [String: CAPPluginCall] = [:]
    /// Este equipo le manda su GPS a otro (ver PhoneLink.swift): el GPS sigue aunque se bloquee la pantalla.
    private var sharing = false
    /// La posición viene del iPhone por Bluetooth: el GPS de este equipo no se usa.
    private var external = false
    private var lastExternal: CLLocation?
    /// Cada posición del GPS de este equipo.
    var onLocation: ((CLLocation) -> Void)?
    /// Recibiendo del iPhone, el GPS propio solo se enciende al grabar, para que iOS no duerma la app.
    private var gpsNeeded: Bool { recordingOn || sharing || (!external && !watchers.isEmpty) }

    func setSource(sharing: Bool, external: Bool) {
        self.sharing = sharing
        self.external = external
        lastExternal = nil
        refresh()
    }

    func receiveExternal(_ l: CLLocation) {
        guard external else { return }
        lastExternal = l
        deliver([l])
    }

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
        // Al volver a la app, el GPS se vuelve a pedir por si iOS lo detuvo mientras no estaba a la vista.
        NotificationCenter.default.addObserver(self, selector: #selector(appDidBecomeActive),
                                               name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func appDidBecomeActive() {
        DispatchQueue.main.async {
            guard self.gpsNeeded, let m = self.manager else { return }
            m.startUpdatingLocation()
        }
    }

    /// Enciende o apaga el GPS según haga falta para el mapa o para la grabación. Hilo principal.
    private func refresh() {
        if !gpsNeeded {
            manager?.allowsBackgroundLocationUpdates = false
            manager?.stopUpdatingLocation()
            return
        }
        let m = manager ?? CLLocationManager()
        manager = m
        m.delegate = self
        m.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        m.distanceFilter = kCLDistanceFilterNone
        m.activityType = .airborne
        m.pausesLocationUpdatesAutomatically = false
        if m.authorizationStatus == .notDetermined { m.requestWhenInUseAuthorization() }
        // En segundo plano solo sigue si se está grabando o enviando (así no queda el indicador azul sin necesidad).
        m.allowsBackgroundLocationUpdates = recordingOn || sharing
        m.showsBackgroundLocationIndicator = recordingOn || sharing
        m.startUpdatingLocation()
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.recordingOn = true
            self.refresh()
            call.resolve()
        }
    }

    @objc func drain(_ call: CAPPluginCall) {
        call.resolve(["points": takeAll()])
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.recordingOn = false
            self.refresh()
            call.resolve(["points": self.takeAll()])
        }
    }

    @objc func watch(_ call: CAPPluginCall) {
        call.keepAlive = true
        bridge?.saveCall(call)
        DispatchQueue.main.async {
            self.watchers[call.callbackId] = call
            self.refresh()
            // Entrega de inmediato la última posición conocida si es reciente.
            if let l = self.external ? self.lastExternal : self.manager?.location, l.horizontalAccuracy >= 0, -l.timestamp.timeIntervalSinceNow < 10 {
                call.resolve(Self.position(l))
            }
        }
    }

    @objc func clearWatch(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async {
            if let c = self.watchers.removeValue(forKey: id) { self.bridge?.releaseCall(c) }
            self.refresh()
            call.resolve()
        }
    }

    /// Misma forma que entrega el plugin Geolocation de Capacitor (la lee geolocationShim).
    private static func position(_ l: CLLocation) -> [String: Any] {
        let coords: [String: Any] = [
            "latitude": l.coordinate.latitude,
            "longitude": l.coordinate.longitude,
            "accuracy": l.horizontalAccuracy,
            "altitude": l.verticalAccuracy >= 0 ? l.altitude : NSNull(),
            "altitudeAccuracy": l.verticalAccuracy >= 0 ? l.verticalAccuracy : NSNull(),
            "speed": l.speed,
            "course": l.course,
        ]
        return ["timestamp": (l.timestamp.timeIntervalSince1970 * 1000).rounded(), "coords": coords]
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
        let good = locations.filter { $0.horizontalAccuracy >= 0 }
        if let last = good.last { onLocation?(last) }
        if !external { deliver(good) }
    }

    /// Entrega posiciones al mapa y a la grabación, vengan del GPS propio o del iPhone.
    private func deliver(_ good: [CLLocation]) {
        if let last = good.last {
            let data = Self.position(last)
            DispatchQueue.main.async {
                for c in self.watchers.values { c.resolve(data) }
            }
        }
        DispatchQueue.main.async {
            guard self.recordingOn else { return }
            self.queue.async {
                for l in good {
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
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let st = manager.authorizationStatus
        DispatchQueue.main.async {
            if st == .denied || st == .restricted {
                // Recibiendo del iPhone, el permiso de este equipo no hace falta para el mapa.
                if !self.external { for c in self.watchers.values { c.reject("Location permission denied") } }
            } else if st == .authorizedWhenInUse || st == .authorizedAlways {
                if self.gpsNeeded { manager.startUpdatingLocation() }
            }
        }
    }

    // Un error pasajero (sin señal un momento) no detiene el GPS: iOS sigue intentando solo.
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
