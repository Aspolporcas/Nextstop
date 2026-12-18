import SwiftUI
import UIKit

struct ContentView: View {
    @EnvironmentObject private var reader: NFCReader
    @State private var copied = false
    @State private var confirmWrite = false

    private let cobalt = Color(red: 0x12 / 255, green: 0x40 / 255, blue: 0xE0 / 255)

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        Image(systemName: "wave.3.right.circle.fill")
                            .font(.system(size: 56))
                            .foregroundStyle(cobalt)
                        Text("Encoste o cartão no topo do iPhone, perto da câmera, e segure parado.")
                            .foregroundStyle(.secondary)
                        Button {
                            reader.scan()
                        } label: {
                            Label("Ler e diagnosticar", systemImage: "sensor.tag.radiowaves.forward")
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(cobalt)

                        Button {
                            confirmWrite = true
                        } label: {
                            Label("Testar se dá para alterar", systemImage: "pencil.and.outline")
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.bordered)
                        .tint(cobalt)

                        if !reader.isAvailable {
                            Text("NFC indisponível neste aparelho (precisa de iPhone 7 ou mais novo).")
                                .font(.footnote).foregroundStyle(.red)
                        }
                        if let err = reader.errorMessage {
                            Text(err).font(.footnote).foregroundStyle(.red)
                        }
                    }
                    .disabled(!reader.isAvailable)
                    .padding(.vertical, 8)
                }

                if let scan = reader.last {
                    if let verdict = scan.verdict {
                        Section {
                            Label(verdict, systemImage: icon(scan.verdictLevel ?? .info))
                                .font(.headline)
                                .foregroundStyle(color(scan.verdictLevel ?? .info))
                                .padding(.vertical, 6)
                        }
                    }

                    Section("Cartão") {
                        LabeledContent("Chip", value: scan.chip)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Número de série (UID)").font(.caption).foregroundStyle(.secondary)
                            Text(scan.uid)
                                .font(.system(.title3, design: .monospaced).weight(.semibold))
                                .textSelection(.enabled)
                        }
                        LabeledContent("Lido em", value: scan.date.formatted(date: .abbreviated, time: .standard))
                    }

                    if let checks = scan.checks, !checks.isEmpty {
                        Section("Diagnóstico") {
                            ForEach(checks) { c in
                                HStack(alignment: .top, spacing: 10) {
                                    Image(systemName: icon(c.level)).foregroundStyle(color(c.level))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(c.title).font(.subheadline.weight(.semibold))
                                        Text(c.value).font(.subheadline).foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                    }

                    if !scan.records.isEmpty {
                        Section("Dados gravados") {
                            ForEach(scan.records) { r in
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(r.kind).font(.caption).foregroundStyle(.secondary)
                                    Text(r.value).textSelection(.enabled)
                                }
                            }
                        }
                    }

                    Section {
                        HStack {
                            Button(copied ? "Copiado" : "Copiar resultado") {
                                UIPasteboard.general.string = scan.summary
                                copied = true
                                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                            }
                            Spacer()
                            ShareLink(item: scan.summary) { Label("Compartilhar", systemImage: "square.and.arrow.up") }
                        }
                        .buttonStyle(.borderless)
                    }
                }

                if reader.history.count > 1 {
                    Section("Histórico") {
                        ForEach(reader.history.dropFirst()) { s in
                            HStack(spacing: 10) {
                                Image(systemName: icon(s.verdictLevel ?? .info)).foregroundStyle(color(s.verdictLevel ?? .info))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(s.uid).font(.system(.body, design: .monospaced))
                                    Text("\(s.chip) · \(s.date.formatted(date: .abbreviated, time: .shortened))")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                        Button("Apagar histórico", role: .destructive) { reader.clearHistory() }
                    }
                }

                Section("Como interpretar") {
                    Text("Verde: protegido. Laranja: atenção. Vermelho: qualquer celular consegue alterar o cartão.")
                    Text("O UID sempre aparece, mesmo em cartões seguros. Cartões de banco, transporte e crachás costumam mostrar só chip e UID porque o resto é criptografado.")
                    Text("Se nada acontecer ao encostar, o chip pode ser MIFARE Classic, que o iPhone não lê.")
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
            .navigationTitle("Leitor NFC")
            .confirmationDialog("Testar gravação", isPresented: $confirmWrite, titleVisibility: .visible) {
                Button("Testar agora") { reader.testWrite() }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text("O app tenta regravar no cartão exatamente o mesmo conteúdo que já está nele, sem mudar nada. Se o cartão aceitar, ele pode ser alterado. Cartões vazios ou bloqueados não são gravados.")
            }
        }
    }

    private func icon(_ l: CheckLevel) -> String {
        switch l {
        case .ok: return "checkmark.shield.fill"
        case .warn: return "exclamationmark.triangle.fill"
        case .bad: return "xmark.octagon.fill"
        case .info: return "info.circle.fill"
        }
    }

    private func color(_ l: CheckLevel) -> Color {
        switch l {
        case .ok: return .green
        case .warn: return .orange
        case .bad: return .red
        case .info: return cobalt
        }
    }
}
