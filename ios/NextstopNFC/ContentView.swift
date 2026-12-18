import SwiftUI
import UIKit

struct ContentView: View {
    @EnvironmentObject private var reader: NFCReader
    @State private var copied = false

    private let cobalt = Color(red: 0x12 / 255, green: 0x40 / 255, blue: 0xE0 / 255)

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        Image(systemName: "wave.3.right.circle.fill")
                            .font(.system(size: 56))
                            .foregroundStyle(cobalt)
                        Text("Encoste o cartão no topo do iPhone, perto da câmera.")
                            .foregroundStyle(.secondary)
                        Button {
                            reader.scan()
                        } label: {
                            Label("Ler cartão", systemImage: "sensor.tag.radiowaves.forward")
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(cobalt)
                        .disabled(!reader.isAvailable)

                        if !reader.isAvailable {
                            Text("NFC indisponível neste aparelho (precisa de iPhone 7 ou mais novo).")
                                .font(.footnote).foregroundStyle(.red)
                        }
                        if let err = reader.errorMessage {
                            Text(err).font(.footnote).foregroundStyle(.red)
                        }
                    }
                    .padding(.vertical, 8)
                }

                if let scan = reader.last {
                    Section("Última leitura") {
                        LabeledContent("Chip", value: scan.chip)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Número de série (UID)").font(.caption).foregroundStyle(.secondary)
                            Text(scan.uid)
                                .font(.system(.title3, design: .monospaced).weight(.semibold))
                                .textSelection(.enabled)
                        }
                        LabeledContent("Lido em", value: scan.date.formatted(date: .abbreviated, time: .standard))
                        ForEach(scan.records) { r in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(r.kind).font(.caption).foregroundStyle(.secondary)
                                Text(r.value).textSelection(.enabled)
                            }
                        }
                        if let note = scan.note {
                            Text(note).font(.footnote).foregroundStyle(.secondary)
                        }
                        HStack {
                            Button(copied ? "Copiado" : "Copiar") {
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
                            VStack(alignment: .leading, spacing: 2) {
                                Text(s.uid).font(.system(.body, design: .monospaced))
                                Text("\(s.chip) · \(s.date.formatted(date: .abbreviated, time: .shortened))")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Button("Apagar histórico", role: .destructive) { reader.clearHistory() }
                    }
                }

                Section {
                    Text("Cartões de transporte, banco e crachás costumam ser criptografados: o iPhone mostra o chip e o UID, mas não saldo nem dados internos.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Leitor NFC")
        }
    }
}
