import CoreNFC
import Foundation

enum CheckLevel: String, Codable { case ok, warn, bad, info }

struct NFCCheck: Identifiable, Codable, Hashable {
    var id = UUID()
    let title: String
    let value: String
    let level: CheckLevel

    init(_ title: String, _ value: String, _ level: CheckLevel) {
        self.title = title
        self.value = value
        self.level = level
    }
}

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
    var checks: [NFCCheck]? = nil
    var verdict: String? = nil
    var verdictLevel: CheckLevel? = nil

    var summary: String {
        var lines = ["Chip: \(chip)", "UID: \(uid)", "Lido em: \(date.formatted(date: .abbreviated, time: .standard))"]
        if let verdict { lines.append("Resultado: \(verdict)") }
        lines += (checks ?? []).map { "\($0.title): \($0.value)" }
        lines += records.map { "\($0.kind): \($0.value)" }
        return lines.joined(separator: "\n")
    }
}

extension Data {
    var hex: String { map { String(format: "%02X", $0) }.joined(separator: ":") }
}

/// Lê cartões e tags NFC com Core NFC e faz um diagnóstico de segurança:
/// tipo do chip, UID, dados NDEF, senha, bloqueios e (opcional) teste de gravação.
final class NFCReader: NSObject, ObservableObject {
    enum Mode { case read, writeTest }

    @Published var last: NFCScan?
    @Published var history: [NFCScan] = []
    @Published var errorMessage: String?

    private var session: NFCTagReaderSession?
    private var mode: Mode = .read
    private let storeKey = "nfc-history-v2"

    var isAvailable: Bool { NFCTagReaderSession.readingAvailable }

    override init() {
        super.init()
        if let data = UserDefaults.standard.data(forKey: storeKey),
           let saved = try? JSONDecoder().decode([NFCScan].self, from: data) {
            history = saved
            last = saved.first
        }
    }

    func scan() { start(.read) }
    func testWrite() { start(.writeTest) }

    private func start(_ mode: Mode) {
        errorMessage = nil
        guard isAvailable else {
            errorMessage = "Este aparelho não tem leitura NFC disponível."
            return
        }
        self.mode = mode
        session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self, queue: nil)
        session?.alertMessage = mode == .read
            ? "Aproxime o cartão do topo do iPhone, perto da câmera."
            : "Teste de gravação: encoste o cartão e segure parado até terminar."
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

    private static func describe(_ tag: NFCTag) -> (chip: String, uid: String, ndef: (any NFCNDEFTag)?, crypto: Bool) {
        switch tag {
        case .miFare(let t):
            switch t.mifareFamily {
            case .ultralight: return ("MIFARE Ultralight / NTAG", t.identifier.hex, t, false)
            case .plus: return ("MIFARE Plus", t.identifier.hex, t, true)
            case .desfire: return ("MIFARE DESFire", t.identifier.hex, t, true)
            default: return ("MIFARE (família desconhecida)", t.identifier.hex, t, false)
            }
        case .iso7816(let t):
            return ("ISO 7816 / ISO 14443-4 (cartão inteligente)", t.identifier.hex, t, true)
        case .iso15693(let t):
            return ("ISO 15693 (NFC-V)", t.identifier.hex, t, false)
        case .feliCa(let t):
            return ("FeliCa", t.currentIDm.hex, t, false)
        @unknown default:
            return ("Desconhecido", "—", nil, false)
        }
    }

    // MARK: - Diagnóstico de NTAG / MIFARE Ultralight

    /// Lê versão, bytes de bloqueio e configuração de senha (AUTH0/PROT) sem alterar nada.
    /// Retorna os itens do diagnóstico, o modelo exato (se identificado) e se há senha.
    private static func ultralightChecks(_ t: NFCMiFareTag, done: @escaping ([NFCCheck], String?, Bool?) -> Void) {
        t.sendMiFareCommand(commandPacket: Data([0x60])) { verData, verErr in
            let ver = [UInt8](verData)
            var model: String?
            var cfgPage: UInt8?
            var lastUserPage: UInt8?
            if verErr == nil, ver.count >= 8 {
                switch (ver[2], ver[6]) {
                case (0x04, 0x0F): model = "NTAG213"; cfgPage = 0x29; lastUserPage = 0x27
                case (0x04, 0x11): model = "NTAG215"; cfgPage = 0x83; lastUserPage = 0x81
                case (0x04, 0x13): model = "NTAG216"; cfgPage = 0xE3; lastUserPage = 0xE1
                case (0x03, 0x0B): model = "MIFARE Ultralight EV1 (MF0UL11)"; cfgPage = 0x10; lastUserPage = 0x0F
                case (0x03, 0x0E): model = "MIFARE Ultralight EV1 (MF0UL21)"; cfgPage = 0x25; lastUserPage = 0x23
                default: break
                }
            }
            var checks: [NFCCheck] = []
            if let model { checks.append(NFCCheck("Modelo do chip", model, .info)) }

            t.sendMiFareCommand(commandPacket: Data([0x30, 0x02])) { p2Data, p2Err in
                let p2 = [UInt8](p2Data)
                if p2Err == nil, p2.count >= 16 {
                    let locked = p2[2] != 0 || p2[3] != 0
                    checks.append(NFCCheck(
                        "Travas permanentes",
                        locked ? "Há páginas travadas (bytes \(String(format: "%02X %02X", p2[2], p2[3])))" : "Nenhuma página travada",
                        locked ? .ok : .warn))
                }
                guard let cfgPage, let lastUserPage else {
                    done(checks, model, nil)
                    return
                }
                t.sendMiFareCommand(commandPacket: Data([0x30, cfgPage])) { cData, cErr in
                    let c = [UInt8](cData)
                    guard cErr == nil, c.count >= 16 else {
                        checks.append(NFCCheck("Senha", "Configuração bloqueada para leitura: provavelmente protegido por senha", .ok))
                        done(checks, model, true)
                        return
                    }
                    let auth0 = c[3]
                    let prot = (c[4] & 0x80) != 0
                    if auth0 <= lastUserPage {
                        let what = prot ? "leitura e gravação exigem senha" : "gravação exige senha"
                        checks.append(NFCCheck("Senha", "Ativa a partir da página \(auth0): \(what)", .ok))
                        done(checks, model, true)
                    } else {
                        checks.append(NFCCheck("Senha", "Nenhuma senha configurada", .warn))
                        done(checks, model, false)
                    }
                }
            }
        }
    }

    // MARK: - Resultado geral

    private static func verdict(status: NFCNDEFStatus?, password: Bool?, wrote: Bool?, crypto: Bool) -> (String, CheckLevel) {
        if wrote == true { return ("Não está seguro: este cartão pode ser alterado por qualquer celular.", .bad) }
        if wrote == false || password == true || status == .readOnly { return ("Protegido contra alteração.", .ok) }
        if status == .readWrite { return ("Atenção: o cartão parece aceitar gravação sem senha. Use “Testar se dá para alterar” para confirmar.", .warn) }
        if crypto { return ("Dados internos protegidos por criptografia. Só o UID é visível, o que é normal.", .ok) }
        return ("Leitura OK, mas não deu para avaliar a proteção deste chip.", .info)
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
        let mode = self.mode

        session.connect(to: tag) { error in
            if let error {
                session.invalidate(errorMessage: "Falha ao conectar: \(error.localizedDescription)")
                return
            }
            let info = Self.describe(tag)
            var chip = info.chip
            var password: Bool?
            var checks: [NFCCheck] = [
                NFCCheck("Leitura", "OK, o cartão respondeu", .ok),
                NFCCheck("Número de série (UID)", "Aparece em qualquer cartão; isso é normal", .info),
            ]

            func finish(_ status: NFCNDEFStatus?, _ records: [NFCRecordInfo], wrote: Bool?) {
                let v = Self.verdict(status: status, password: password, wrote: wrote, crypto: info.crypto)
                self.publish(NFCScan(date: Date(), chip: chip, uid: info.uid, records: records,
                                     checks: checks, verdict: v.0, verdictLevel: v.1))
                session.alertMessage = "Diagnóstico concluído."
                session.invalidate()
            }

            let checkNDEF = {
                guard let ndef = info.ndef else {
                    checks.append(NFCCheck("Dados NDEF", "Chip sem suporte a NDEF", .info))
                    finish(nil, [], wrote: nil)
                    return
                }
                ndef.queryNDEFStatus { status, capacity, qErr in
                    if qErr != nil || status == .notSupported {
                        checks.append(NFCCheck("Dados NDEF", "Não acessíveis (não formatado ou protegido)", .info))
                        if mode == .writeTest {
                            checks.append(NFCCheck("Teste de gravação", "Não tentei: o cartão não tem área NDEF acessível", .info))
                        }
                        finish(.notSupported, [], wrote: nil)
                        return
                    }
                    checks.append(NFCCheck("Capacidade", "\(capacity) bytes", .info))
                    if status == .readOnly {
                        checks.append(NFCCheck("Gravação", "Bloqueada (somente leitura)", .ok))
                    } else {
                        checks.append(password == true
                            ? NFCCheck("Gravação", "Exige senha", .ok)
                            : NFCCheck("Gravação", "Marcada como liberada", .warn))
                    }
                    ndef.readNDEF { message, _ in
                        let records = message?.records.map(Self.decode) ?? []
                        checks.append(NFCCheck("Dados NDEF",
                                               records.isEmpty ? "Vazio" : "\(records.count) registro(s) legível(is) por qualquer celular",
                                               records.isEmpty ? .info : .warn))
                        guard mode == .writeTest else {
                            finish(status, records, wrote: nil)
                            return
                        }
                        if status == .readOnly {
                            checks.append(NFCCheck("Teste de gravação", "Não tentei: o cartão está bloqueado", .ok))
                            finish(status, records, wrote: nil)
                        } else if let message, !message.records.isEmpty {
                            // Regrava exatamente a mesma mensagem: prova se aceita gravação sem mudar o conteúdo.
                            ndef.writeNDEF(message) { wErr in
                                if let wErr {
                                    checks.append(NFCCheck("Teste de gravação", "Recusada: \(wErr.localizedDescription)", .ok))
                                    finish(status, records, wrote: false)
                                } else {
                                    checks.append(NFCCheck("Teste de gravação", "Aceita: regravei o mesmo conteúdo, então o cartão pode ser alterado", .bad))
                                    finish(status, records, wrote: true)
                                }
                            }
                        } else {
                            checks.append(NFCCheck("Teste de gravação", "Cartão vazio: não gravei nada para não alterá-lo", .info))
                            finish(status, records, wrote: nil)
                        }
                    }
                }
            }

            if case .miFare(let m) = tag, m.mifareFamily == .ultralight {
                Self.ultralightChecks(m) { extra, model, pwd in
                    if let model { chip = model }
                    password = pwd
                    checks += extra
                    checkNDEF()
                }
            } else {
                checkNDEF()
            }
        }
    }
}
