# Nextstop

## Leitor NFC para iPhone (`ios/`)

App nativo em SwiftUI + Core NFC. Lê o tipo do chip, o número de série (UID) e os registros NDEF (texto, links, MIME) de cartões e tags, com histórico, copiar e compartilhar.

O iPhone não permite NFC em sites (Safari não tem Web NFC), por isso é um app.

### Requisitos
- Mac com Xcode 15 ou mais novo
- iPhone 7 ou mais novo, iOS 16+
- Conta Apple Developer. Para instalar no próprio iPhone a conta gratuita pode não liberar a capacidade "NFC Tag Reading"; com a conta paga (US$ 99/ano) funciona e também permite TestFlight.

### Rodar no iPhone
```sh
brew install xcodegen
cd ios
xcodegen generate
open NextstopNFC.xcodeproj
```
No Xcode: target **NextstopNFC** → *Signing & Capabilities* → escolha seu **Team** (troque o Bundle Identifier se pedir) → conecte o iPhone → **Run**.
No iPhone, autorize o desenvolvedor em Ajustes → Geral → VPN e Gerenciamento de Dispositivos, e ative o Modo Desenvolvedor se for solicitado.

### Limitações
Cartões de transporte, banco e crachás costumam ser criptografados: o app mostra chip e UID, não saldo nem dados internos. MIFARE Classic não é suportado pelo iPhone.

## Leitor NFC web (`index.html`)
Versão web com Web NFC. Funciona só no Chrome para Android.
