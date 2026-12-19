# Nextstop · Mapa imersivo da Vila JK

Mapa interativo em 3D da Vila JK com os mapas da casa (**Standard 1, Standard 2, Standard 3 e Show 3**): a pessoa
escolhe o mapa no topo, vê o salão de cima, toca em uma mesa, lounge, sofá ou suíte e confere a vista do palco daquele
lugar.

- **Abrir:** `dist/index.html` é um arquivo único (JS, CSS, dados e fonte embutidos). Funciona offline,
  direto do disco ou em qualquer hospedagem estática.
- **Sem 3D?** Se o navegador não abrir WebGL, o app mostra o mesmo mapa em 2D (teste com `?2d` na URL).
- **Link direto:** `index.html#lugar=L24` abre com o Lounge 24 selecionado; `#lugar=L24&vista` já abre a vista 360°.
  Outro mapa: `#mapa=standard-2`, `#mapa=standard-3` ou `#mapa=show-3` (junta com o resto: `#mapa=show-3&lugar=F32&vista`).
  Sem `mapa=`, abre o Standard 1. Os sofás usam a letra F (`F32`).

## O que tem na tela

| Tela | O que faz |
|---|---|
| Abertura | Tomada do salão, com o botão **Escolher lugar**. |
| Seletor de mapa | Pílula sob o logo (**Mapa Standard 1 ⌄**): lista os quatro mapas com o total de lugares. Escolher outro recarrega a página já no salão, com a nova distribuição, e o link passa a ter `#mapa=`. |
| Mapa | Vista de cima com os lugares numerados (86 no Standard 1, 96 no Standard 2, 81 no Standard 3, 97 no Show 3). Filtros por nível (mezanino, camarote, pista) e por categoria (legenda). Arrastar move, rolar/pinçar dá zoom. |
| Painel do lugar | Número, nome, capacidade e posição no salão, com **Ver daqui**. O botão **Reservar** está desligado por enquanto (veja Ajustes). |
| Vista 360° | Primeira pessoa a partir do lugar escolhido; arrastar gira a cabeça. Setas passam para o lugar seguinte. |
| Palco / Bares | Tomadas do palco e dos três bares. |

## Ajustes

- **Botão Reservar:** `src/app/config.js`. Está com `reservar: false` (o mapa serve só para ver os espaços). Com `true` ele volta
  no painel e na vista 360° e abre o WhatsApp com a mensagem pronta (`whatsapp` com DDI e DDD; vazio = a pessoa escolhe o contato).
- **Textos dos lugares:** `src/app/describe.js`.
- **Dados do mapa:** `src/data/venue.json` (a casa + os lugares do Standard 1), gerado a partir de
  `docs/mapa-original.png` por `python3 tools/digitize/build_venue.py` (precisa de `opencv-python-headless` e `numpy`).
  Posições, formatos, números e capacidades vêm do mapa impresso.
- **Outros mapas:** `src/data/mapas.json`, gerado a partir de `docs/mapas/*.jpg` por `python3 tools/digitize/build_mapas.py`
  (rode depois do `build_venue.py`). A casa é a mesma em todos; cada mapa guarda os lugares iguais ao Standard 1
  (`keep`), os novos ou mudados (`add`) e a legenda (no Show 3 as mesas são de 8 e de 5 pessoas). Para um mapa novo:
  ponha a imagem em `docs/mapas/`, escreva a tabela de números (centro de cada forma em pixels) e acrescente em `MAPS`.
- **Público:** ~350 pessoas em pé na pista e nos camarotes (`src/world/publico.js`), com o corpo de `src/world/pessoa.js`:
  camiseta de manga curta da casa, calça, tênis e cabelo (curto, raspado, comprido ou coque); umas levantam o braço ou o
  celular, outras seguram um copo. As quatro camisetas vêm da foto `docs/camisetas/camisetas.jpg`: as costas são o recorte
  da foto (`src/world/camisetas.jpg`, gerado por `python3 tools/digitize/camisetas.py`) e a frente leva o logo no meio do
  peito. Para trocar uma estampa, substitua a foto (ou ajuste `BOXES` no script) e rode o script de novo.
- **Marca:** os logos oficiais ficam em `docs/brand/` (PNGs enviados pela Vila JK). O site usa a versão
  vetorial `src/brand/logo.json`, gerada por `python3 tools/brand/trace_logo.py`; o build a embute no HTML
  (cabeçalho, abertura, carregamento e ícone da aba) e o telão do palco em 3D desenha o mesmo traçado.

### Suposições (o mapa impresso não informa)

- **Escala:** 1 px do mapa = 5 cm (um lounge de 10 pessoas fica com ~3,9 × 2,2 m). Constante `SCALE` no script.
- **Alturas:** camarote (lounges 2 a 10) a +1,2 m e mezanino (suíte, lounges 11 a 13, mesas 41 a 47, bar do topo)
  a +2,4 m, deduzidas da posição das escadas. Constante `LEVELS` no script.
- **Lounge 17:** fica num patamar de 0,85 m (5 degraus) com murinho e escada no canto sudeste, descendo para o lado
  do bar da pista (vídeo da casa). Altura e lado da escada são estimativa. `PLATFORMS`/`STAIRS` no script.
- **Standard 2 e Show 3:** foram desenhados com a área à direita do bar central mais larga do que a casa. Os sofás 32–38
  e as mesas 86–98 foram encaixados na área real (centros na mesma proporção, formas 15% menores).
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
src/data/venue.json          dados digitalizados do mapa (casa + Standard 1)
src/data/mapas.json          outros mapas (Standard 2, Standard 3, Show 3)
src/brand/                   logos da Vila JK em vetor (logo.json) e desenho em canvas
tools/brand/                 script que vetoriza os logos de docs/brand
tools/digitize/              scripts que geram venue.json e mapas.json a partir das imagens
tools/shot.mjs               capturas de tela automáticas (Playwright)
```
