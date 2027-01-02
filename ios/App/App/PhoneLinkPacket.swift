import Foundation

/// Mensaje con la posición que el iPhone manda al iPad por Bluetooth (26 bytes, little-endian):
///   0 versión (1) · 1 banderas · 2 secuencia u16 · 4 lat i32 (1e-7°) · 8 lon i32 (1e-7°) · 12 altitud i32 (cm)
///   16 precisión u16 (dm) · 18 precisión vertical u16 (dm) · 20 velocidad u16 (cm/s) · 22 rumbo u16 (0,01°)
///   24 antigüedad u16 (ms)
/// Se manda la antigüedad y no la hora, para que no importe si los relojes de los dos equipos difieren.
/// Solo usa Foundation: la compilación de GitHub lo prueba con ios/PacketTest/main.swift.
struct PhoneLinkPacket: Equatable {
    static let size = 26

    struct Fix: Equatable {
        var lat: Double
        var lon: Double
        var altM: Double?
        var accuracyM: Double
        var altAccuracyM: Double?
        var speedMs: Double?
        var courseDeg: Double?
        var ageMs: Int
    }

    var seq: UInt16
    /// nil: el iPhone está conectado, pero su GPS no tiene posición reciente.
    var fix: Fix?

    private static let hasFix: UInt8 = 1, hasAlt: UInt8 = 2, hasSpeed: UInt8 = 4, hasCourse: UInt8 = 8

    private static func clamp(_ v: Double) -> UInt16 { UInt16(max(0, min(65535, v.rounded()))) }

    func encode() -> Data {
        var bytes: [UInt8] = []
        func put<T: FixedWidthInteger>(_ v: T) {
            for i in 0..<(T.bitWidth / 8) { bytes.append(UInt8(truncatingIfNeeded: v >> (8 * i))) }
        }
        var flags: UInt8 = 0
        if let f = fix {
            flags |= Self.hasFix
            if f.altM != nil { flags |= Self.hasAlt }
            if f.speedMs != nil { flags |= Self.hasSpeed }
            if f.courseDeg != nil { flags |= Self.hasCourse }
        }
        put(UInt8(1))
        put(flags)
        put(seq)
        put(Int32(((fix?.lat ?? 0) * 1e7).rounded()))
        put(Int32(((fix?.lon ?? 0) * 1e7).rounded()))
        put(Int32(((fix?.altM ?? 0) * 100).rounded()))
        put(Self.clamp((fix?.accuracyM ?? 0) * 10))
        put(Self.clamp((fix?.altAccuracyM ?? 0) * 10))
        put(Self.clamp((fix?.speedMs ?? 0) * 100))
        put(Self.clamp((fix?.courseDeg ?? 0) * 100))
        put(Self.clamp(Double(fix?.ageMs ?? 0)))
        return Data(bytes)
    }

    init(seq: UInt16, fix: Fix?) {
        self.seq = seq
        self.fix = fix
    }

    init?(data: Data) {
        let b = [UInt8](data)
        guard b.count >= Self.size, b[0] == 1 else { return nil }
        func u16(_ i: Int) -> UInt16 { UInt16(b[i]) | UInt16(b[i + 1]) << 8 }
        func i32(_ i: Int) -> Int32 {
            Int32(bitPattern: UInt32(u16(i)) | UInt32(u16(i + 2)) << 16)
        }
        let flags = b[1]
        seq = u16(2)
        guard flags & Self.hasFix != 0 else { fix = nil; return }
        let lat = Double(i32(4)) / 1e7, lon = Double(i32(8)) / 1e7
        guard abs(lat) <= 90, abs(lon) <= 180 else { return nil }
        let alt = flags & Self.hasAlt != 0
        fix = Fix(
            lat: lat, lon: lon,
            altM: alt ? Double(i32(12)) / 100 : nil,
            accuracyM: Double(u16(16)) / 10,
            altAccuracyM: alt ? Double(u16(18)) / 10 : nil,
            speedMs: flags & Self.hasSpeed != 0 ? Double(u16(20)) / 100 : nil,
            courseDeg: flags & Self.hasCourse != 0 ? Double(u16(22)) / 100 : nil,
            ageMs: Int(u16(24))
        )
    }
}
