import CoreNFC
import Foundation

struct NFCRecordInfo: Identifiable, Codable, Hashable {
    var id = UUID()
    let kind: String
    let value: String
}

struct NFCScan: Identifiable, Codable, Hashable {
    var id = UUID()
    let date: Date
    let chip: String
    let uid: String
    let records: [NFCRecordInfo]
    let note: String?

    var summary: String {
        var lines = ["Chip: \(chip)", "UID: \(uid)", "Lido em: \(date.formatted(date: .abbreviated, time: .standard))"]
        lines += records.map { "\($0.kind): \($0.value)" }
        if let note { lines.append(note) }
        return lines.joined(separator: "\n")
    }
}

extension Data {
    var hex: String { map { String(format: "%02X", $0) }.joined(separator: ":") }
}

/// Lê cartões e tags NFC com Core NFC: tipo do chip, UID e registros NDEF.
final class NFCReader: NSObject, ObservableObject {
    @Published var last: NFCScan?
    @Published var history: [NFCScan] = []
    @Published var errorMessage: String?

    private var session: NFCTagReaderSession?
    private let storeKey = "nfc-history"

    var isAvailable: Bool { NFCTagReaderSession.readingAvailable }

    override init() {
        super.init()
        if let data = UserDefaults.standard.data(forKey: storeKey),
           let saved = try? JSONDecoder().decode([NFCScan].self, from: data) {
            history = saved
            last = saved.first
        }
    }

    func scan() {
        errorMessage = nil
        guard isAvailable else {
            errorMessage = "Este aparelho não tem leitura NFC disponível."
            return
        }
        session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self, queue: nil)
        session?.alertMessage = "Aproxime o cartão do topo do iPhone, perto da câmera."
        session?.begin()
    }

    func clearHistory() {
        history = []
        last = nil
        UserDefaults.standard.removeObject(forKey: storeKey)
    }

    private func publish(_ scan: NFCScan) {
        DispatchQueue.main.async {
            self.last = scan
            self.history.insert(scan, at: 0)
            self.history = Array(self.history.prefix(30))
            if let data = try? JSONEncoder().encode(self.history) {
                UserDefaults.standard.set(data, forKey: self.storeKey)
            }
        }
    }

    // MARK: - Descrição do chip

    private static func describe(_ tag: NFCTag) -> (chip: String, uid: String, ndef: (any NFCNDEFTag)?) {
        switch tag {
        case .miFare(let t):
            let family: String
            switch t.mifareFamily {
            case .ultralight: family = "MIFARE Ultralight / NTAG"
            case .plus: family = "MIFARE Plus"
            case .desfire: family = "MIFARE DESFire"
            default: family = "MIFARE (família desconhecida)"
            }
            return (family, t.identifier.hex, t)
        case .iso7816(let t):
            return ("ISO 7816 / ISO 14443-4", t.identifier.hex, t)
        case .iso15693(let t):
            return ("ISO 15693 (NFC-V)", t.identifier.hex, t)
        case .feliCa(let t):
            return ("FeliCa", t.currentIDm.hex, t)
        @unknown default:
            return ("Desconhecido", "—", nil)
        }
    }

    // MARK: - Decodificação NDEF

    private static func decode(_ p: NFCNDEFPayload) -> NFCRecordInfo {
        if let url = p.wellKnownTypeURIPayload() {
            return NFCRecordInfo(kind: "Link", value: url.absoluteString)
        }
        let (text, locale) = p.wellKnownTypeTextPayload()
        if let text {
            let lang = locale.map { " (\($0.identifier))" } ?? ""
            return NFCRecordInfo(kind: "Texto" + lang, value: text)
        }
        let type = String(data: p.type, encoding: .utf8) ?? p.type.hex
        switch p.typeNameFormat {
        case .empty:
            return NFCRecordInfo(kind: "Vazio", value: "—")
        case .media:
            let body = String(data: p.payload, encoding: .utf8) ?? p.payload.hex
            return NFCRecordInfo(kind: "MIME \(type)", value: body)
        default:
            return NFCRecordInfo(kind: "Tipo \(type)", value: p.payload.hex)
        }
    }
}

extension NFCReader: NFCTagReaderSessionDelegate {
    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        if let e = error as? NFCReaderError,
           e.code != .readerSessionInvalidationErrorUserCanceled,
           e.code != .readerSessionInvalidationErrorFirstNDEFTagRead {
            DispatchQueue.main.async { self.errorMessage = e.localizedDescription }
        }
        self.session = nil
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        if tags.count > 1 {
            session.alertMessage = "Mais de um cartão detectado. Afaste os outros e tente de novo."
            session.restartPolling()
            return
        }
        guard let tag = tags.first else { return }

        session.connect(to: tag) { error in
            if let error {
                session.invalidate(errorMessage: "Falha ao conectar: \(error.localizedDescription)")
                return
            }
            let info = Self.describe(tag)

            func finish(_ records: [NFCRecordInfo], note: String?) {
                self.publish(NFCScan(date: Date(), chip: info.chip, uid: info.uid, records: records, note: note))
                session.alertMessage = "Cartão lido!"
                session.invalidate()
            }

            guard let ndef = info.ndef else {
                finish([], note: "Chip sem suporte a NDEF.")
                return
            }
            ndef.queryNDEFStatus { status, capacity, error in
                if error != nil || status == .notSupported {
                    finish([], note: "Sem dados NDEF legíveis (cartão vazio ou protegido).")
                    return
                }
                ndef.readNDEF { message, error in
                    let records = message?.records.map(Self.decode) ?? []
                    let lock = status == .readOnly ? "somente leitura" : "gravável"
                    let note = records.isEmpty
                        ? "Tag NDEF vazia (\(capacity) bytes, \(lock))."
                        : "Capacidade \(capacity) bytes, \(lock)."
                    finish(records, note: note)
                }
            }
        }
    }
}
