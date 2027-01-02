import Foundation

// Prueba del mensaje Bluetooth iPhone → iPad. Se compila junto a PhoneLinkPacket.swift (ver ios.yml).
func check(_ ok: Bool, _ what: String) {
    if !ok { print("FALLA: \(what)"); exit(1) }
}

// Santiago (coordenadas negativas), crucero a 14.000 ft.
let fix = PhoneLinkPacket.Fix(lat: -33.4563217, lon: -70.5467891, altM: 4267.25, accuracyM: 4.7, altAccuracyM: 3.5,
                              speedMs: 72.02, courseDeg: 359.99, ageMs: 180)
let full = PhoneLinkPacket(seq: 65535, fix: fix)
check(full.encode().count == PhoneLinkPacket.size, "tamaño")
check(PhoneLinkPacket(data: full.encode()) == full, "ida y vuelta")
// Un Data recortado no parte en el índice 0.
check(PhoneLinkPacket(data: (Data([9, 9]) + full.encode()).dropFirst(2)) == full, "Data recortado")

let parked = PhoneLinkPacket(seq: 1, fix: .init(lat: -53, lon: -70.85, altM: -12.5, accuracyM: 8, altAccuracyM: 6,
                                                speedMs: nil, courseDeg: nil, ageMs: 0))
check(PhoneLinkPacket(data: parked.encode()) == parked, "sin velocidad ni rumbo, altitud negativa")

let noGps = PhoneLinkPacket(seq: 7, fix: nil)
check(PhoneLinkPacket(data: noGps.encode()) == noGps, "sin GPS")

var huge = fix
huge.accuracyM = 1e9
huge.ageMs = 1_000_000
check(PhoneLinkPacket(data: PhoneLinkPacket(seq: 0, fix: huge).encode())?.fix?.ageMs == 65535, "valores fuera de rango")

check(PhoneLinkPacket(data: Data()) == nil, "vacío")
check(PhoneLinkPacket(data: full.encode().prefix(20)) == nil, "cortado")
var other = full.encode()
other[0] = 2
check(PhoneLinkPacket(data: other) == nil, "otra versión")
print("Mensaje iPhone → iPad: bien")
