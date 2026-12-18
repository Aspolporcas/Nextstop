# Nextstop · Mapa imersivo da Vila JK

Mapa interativo em 3D do **Mapa Standard 1** da Vila JK: a pessoa vê o salão de cima, toca em uma mesa,
lounge ou suíte e confere a vista do palco daquele lugar antes de reservar.

- **Abrir:** `dist/index.html` é um arquivo único (JS, CSS, dados e fonte embutidos). Funciona offline,
  direto do disco ou em qualquer hospedagem estática.
- **Sem 3D?** Se o navegador não abrir WebGL, o app mostra o mesmo mapa em 2D (teste com `?2d` na URL).
- **Link direto:** `index.html#lugar=L24` abre com o Lounge 24 selecionado; `#lugar=L24&vista` já abre a vista 360°.

## O que tem na tela

| Tela | O que faz |
|---|---|
| Abertura | Tomada do salão, com o botão **Escolher lugar**. |
| Mapa | Vista de cima com os 86 lugares numerados. Filtros por nível (mezanino, camarote, pista) e por categoria (legenda). Arrastar move, rolar/pinçar dá zoom. |
| Painel do lugar | Número, nome, capacidade e posição no salão, com **Ver daqui**. O botão **Reservar** está desligado por enquanto (veja Ajustes). |
| Vista 360° | Primeira pessoa a partir do lugar escolhido; arrastar gira a cabeça. Setas passam para o lugar seguinte. |
| Palco / Bares | Tomadas do palco e dos três bares. |

## Ajustes

- **Botão Reservar:** `src/app/config.js`. Está com `reservar: false` (o mapa serve só para ver os espaços). Com `true` ele volta
  no painel e na vista 360° e abre o WhatsApp com a mensagem pronta (`whatsapp` com DDI e DDD; vazio = a pessoa escolhe o contato).
- **Textos dos lugares:** `src/app/describe.js`.
- **Dados do mapa:** `src/data/venue.json`, gerado a partir de `docs/mapa-original.png` por
  `python3 tools/digitize/build_venue.py` (precisa de `opencv-python-headless` e `numpy`).
  Posições, formatos, números e capacidades vêm do mapa impresso.
- **Marca:** os logos oficiais ficam em `docs/brand/` (PNGs enviados pela Vila JK). O site usa a versão
  vetorial `src/brand/logo.json`, gerada por `python3 tools/brand/trace_logo.py`; o build a embute no HTML
  (cabeçalho, abertura, carregamento e ícone da aba) e o telão do palco em 3D desenha o mesmo traçado.

### Suposições (o mapa impresso não informa)

- **Escala:** 1 px do mapa = 5 cm (um lounge de 10 pessoas fica com ~3,9 × 2,2 m). Constante `SCALE` no script.
- **Alturas:** camarote (lounges 2 a 10) a +1,2 m e mezanino (suíte, lounges 11 a 13, mesas 41 a 47, bar do topo)
  a +2,4 m, deduzidas da posição das escadas. Constante `LEVELS` no script.
- **Decoração:** móveis, luzes, telão e treliça são ilustrativos.

## Desenvolvimento

```bash
npm install
npm run dev      # http://localhost:5173 com rebuild automático
npm run build    # gera dist/index.html
```

Estrutura:

```
src/index.html, styles.css   interface
src/main.js                  inicialização (3D, ou 2D de reserva)
src/app/                     estado, painéis, pontos numerados, vista 360°
src/world/                   mundo 3D em three.js (cenário, câmeras, luzes)
src/world-flat.js            mapa 2D de reserva (Canvas 2D)
src/data/venue.json          dados digitalizados do mapa
src/brand/                   logos da Vila JK em vetor (logo.json) e desenho em canvas
tools/brand/                 script que vetoriza os logos de docs/brand
tools/digitize/              script que gera venue.json a partir da imagem
tools/shot.mjs               capturas de tela automáticas (Playwright)
```
