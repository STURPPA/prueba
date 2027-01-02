import Foundation
import UIKit
import Capacitor
import CoreBluetooth
import CoreLocation

/// GPS del iPhone en un iPad sin GPS. La misma app va en los dos equipos: el iPhone «envía» y el iPad «recibe».
/// Va por Bluetooth de baja energía y no por la red, así que:
/// - no usa internet ni señal, y el iPad puede seguir conectado al Wi‑Fi compartido del iPhone;
/// - no hay que emparejar nada en Ajustes de iOS: el iPad busca el servicio de FlyWithFer y se conecta solo.
/// El iPhone sigue enviando con la pantalla bloqueada (modos de segundo plano location y bluetooth-peripheral),
/// mientras no se cierre la app. Lo recibido entra a RumboTrackPlugin en lugar del GPS propio, de modo que el
/// mapa y la grabación no cambian. Todo corre en el hilo principal.
@objc(RumboLinkPlugin)
class RumboLinkPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RumboLinkPlugin"
    let jsName = "RumboLink"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setRole", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
    ]

    enum Role: String { case off, send, receive }
    private static let roleKey = "rumbo.link.role"
    static let serviceID = CBUUID(string: "7B1E4C52-3C0A-4E57-9E0B-52554D424F01")
    static let fixID = CBUUID(string: "7B1E4C52-3C0A-4E57-9E0B-52554D424F02")

    weak var track: RumboTrackPlugin?
    private var role = Role.off
    private var sender: PhoneLinkSender?
    private var receiver: PhoneLinkReceiver?

    override func load() {
        // Se retoma lo elegido la última vez: en el avión basta con abrir la app en los dos equipos.
        let saved = Role(rawValue: UserDefaults.standard.string(forKey: Self.roleKey) ?? "") ?? .off
        DispatchQueue.main.async { self.apply(saved) }
    }

    private func apply(_ next: Role) {
        guard next != role else { return }
        sender?.stop()
        sender = nil
        receiver?.stop()
        receiver = nil
        role = next
        track?.onLocation = nil
        if next == .send {
            let s = PhoneLinkSender()
            sender = s
            track?.onLocation = { [weak s] l in s?.update(l) }
        } else if next == .receive {
            receiver = PhoneLinkReceiver { [weak self] l in self?.track?.receiveExternal(l) }
        }
        track?.setSource(sharing: next == .send, external: next == .receive)
    }

    @objc func setRole(_ call: CAPPluginCall) {
        guard let next = Role(rawValue: call.getString("role") ?? "") else {
            call.reject("role inválido")
            return
        }
        DispatchQueue.main.async {
            UserDefaults.standard.set(next.rawValue, forKey: Self.roleKey)
            self.apply(next)
            call.resolve(self.info())
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.info()) }
    }

    private func info() -> [String: Any] {
        ["role": role.rawValue, "state": sender?.state ?? receiver?.state ?? "off", "receivers": sender?.receivers ?? 0]
    }
}

/// Estado del Bluetooth que impide trabajar, o nil si está encendido.
private func bluetoothProblem(_ m: CBManager) -> String? {
    switch m.state {
    case .poweredOn: return nil
    case .unauthorized: return "denied"
    case .poweredOff: return "btoff"
    case .unsupported: return "unsupported"
    default: return "searching"
    }
}

/// iPhone: publica la posición y se la manda a los iPad conectados.
private final class PhoneLinkSender: NSObject, CBPeripheralManagerDelegate {
    private var manager: CBPeripheralManager!
    private var characteristic: CBMutableCharacteristic?
    private var centrals = Set<UUID>()
    private var last: CLLocation?
    private var lastSent = Date.distantPast
    private var pending = false
    private var seq: UInt16 = 0
    private var timer: Timer?

    var receivers: Int { centrals.count }
    /// searching: esperando al iPad · nofix: conectado, sin GPS · ok: enviando.
    var state: String {
        if let p = bluetoothProblem(manager) { return p }
        if centrals.isEmpty { return "searching" }
        return fresh ? "ok" : "nofix"
    }
    private var fresh: Bool { last.map { -$0.timestamp.timeIntervalSinceNow < 5 } ?? false }

    override init() {
        super.init()
        manager = CBPeripheralManager(delegate: self, queue: nil)
        // Sin posición nueva también se manda un aviso, para que el iPad distinga «sin GPS» de «sin conexión».
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let self, -self.lastSent.timeIntervalSinceNow > 2 else { return }
            self.send()
        }
    }

    func stop() {
        timer?.invalidate()
        if manager.state == .poweredOn {
            manager.stopAdvertising()
            manager.removeAllServices()
        }
        manager.delegate = nil
    }

    func update(_ l: CLLocation) {
        last = l
        send()
    }

    private func send() {
        guard let c = characteristic, !centrals.isEmpty, manager.state == .poweredOn else { return }
        var fix: PhoneLinkPacket.Fix?
        if let l = last, fresh {
            fix = .init(
                lat: l.coordinate.latitude, lon: l.coordinate.longitude,
                altM: l.verticalAccuracy >= 0 ? l.altitude : nil,
                accuracyM: l.horizontalAccuracy,
                altAccuracyM: l.verticalAccuracy >= 0 ? l.verticalAccuracy : nil,
                speedMs: l.speed >= 0 ? l.speed : nil,
                courseDeg: l.course >= 0 ? l.course : nil,
                ageMs: max(0, Int(-l.timestamp.timeIntervalSinceNow * 1000))
            )
        }
        // Si la cola de Bluetooth está llena se reintenta con la posición más nueva, no con una atrasada.
        pending = !manager.updateValue(PhoneLinkPacket(seq: seq, fix: fix).encode(), for: c, onSubscribedCentrals: nil)
        if !pending {
            seq &+= 1
            lastSent = Date()
        }
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        centrals = []
        characteristic = nil
        guard peripheral.state == .poweredOn else { return }
        peripheral.removeAllServices()
        let c = CBMutableCharacteristic(type: RumboLinkPlugin.fixID, properties: [.notify], value: nil, permissions: [.readable])
        let s = CBMutableService(type: RumboLinkPlugin.serviceID, primary: true)
        s.characteristics = [c]
        characteristic = c
        peripheral.add(s)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard error == nil else { return }
        peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [RumboLinkPlugin.serviceID]])
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
        centrals.insert(central.identifier)
        peripheral.setDesiredConnectionLatency(.low, for: central)
        send()
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
        centrals.remove(central.identifier)
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        if pending { send() }
    }
}

/// iPad: busca el iPhone, se conecta y vuelve a buscarlo solo si se corta.
private final class PhoneLinkReceiver: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    private var manager: CBCentralManager!
    private var phone: CBPeripheral?
    private var since = Date()
    private var lastPacket: Date?
    private var lastHadFix = false
    private var lastSeq: UInt16?
    private var lastTime = Date.distantPast
    private var timer: Timer?
    private let onFix: (CLLocation) -> Void
    /// Conectando o conectado sin recibir nada por este tiempo: se corta y se busca de nuevo.
    private static let silence: TimeInterval = 8

    /// searching: buscando el iPhone · nofix: conectado, sin GPS · ok: recibiendo.
    var state: String {
        if let p = bluetoothProblem(manager) { return p }
        guard phone != nil, let t = lastPacket, -t.timeIntervalSinceNow < Self.silence else { return "searching" }
        return lastHadFix ? "ok" : "nofix"
    }

    init(onFix: @escaping (CLLocation) -> Void) {
        self.onFix = onFix
        super.init()
        manager = CBCentralManager(delegate: self, queue: nil)
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.watchdog() }
    }

    func stop() {
        timer?.invalidate()
        if manager.state == .poweredOn {
            manager.stopScan()
            if let p = phone { manager.cancelPeripheralConnection(p) }
        }
        phone = nil
        manager.delegate = nil
    }

    private func watchdog() {
        guard manager.state == .poweredOn else { return }
        guard let p = phone else {
            if !manager.isScanning { search() }
            return
        }
        if -max(since, lastPacket ?? since).timeIntervalSinceNow > Self.silence {
            manager.cancelPeripheralConnection(p)
            search()
        }
    }

    private func search() {
        phone = nil
        lastPacket = nil
        lastSeq = nil
        guard manager.state == .poweredOn else { return }
        // Con la pantalla del iPhone bloqueada, iOS solo lo muestra a quien busca este servicio en particular.
        manager.scanForPeripherals(withServices: [RumboLinkPlugin.serviceID])
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) { search() }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard phone == nil else { return }
        phone = peripheral
        since = Date()
        peripheral.delegate = self
        central.stopScan()
        central.connect(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard peripheral === phone else { return }
        since = Date()
        peripheral.discoverServices([RumboLinkPlugin.serviceID])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        if peripheral === phone { search() }
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        if peripheral === phone { search() }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        for s in peripheral.services ?? [] where s.uuid == RumboLinkPlugin.serviceID {
            peripheral.discoverCharacteristics([RumboLinkPlugin.fixID], for: s)
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        for c in service.characteristics ?? [] where c.uuid == RumboLinkPlugin.fixID {
            peripheral.setNotifyValue(true, for: c)
        }
    }

    // En el iPhone se cerró o apagó el envío.
    func peripheral(_ peripheral: CBPeripheral, didModifyServices invalidatedServices: [CBService]) {
        guard peripheral === phone else { return }
        manager.cancelPeripheralConnection(peripheral)
        search()
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard peripheral === phone, let data = characteristic.value, let p = PhoneLinkPacket(data: data), p.seq != lastSeq else { return }
        lastSeq = p.seq
        lastPacket = Date()
        lastHadFix = p.fix != nil
        guard let f = p.fix else { return }
        // Hora según el reloj del iPad, siempre hacia adelante.
        let time = max(Date().addingTimeInterval(-Double(f.ageMs) / 1000), lastTime.addingTimeInterval(0.001))
        lastTime = time
        onFix(CLLocation(
            coordinate: CLLocationCoordinate2D(latitude: f.lat, longitude: f.lon),
            altitude: f.altM ?? 0, horizontalAccuracy: f.accuracyM, verticalAccuracy: f.altAccuracyM ?? -1,
            course: f.courseDeg ?? -1, speed: f.speedMs ?? -1, timestamp: time
        ))
    }
}
