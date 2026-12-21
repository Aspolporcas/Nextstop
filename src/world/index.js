// Mundo 3D da Vila JK: PBR com luzes reais (ambiente PMREM procedural, piso com reflexo planar,
// até 4 luzes dinâmicas, vidro com transmissão falsa, emissivos + bloom). Ponto de entrada: createWorld.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './util.js';
import { makeLightmap, makeFloorAO, makeWallTextures, makeNoise, makeSign, makeShelf, makeMarquee, makeLogo, makeOnyx, makeEnvironment } from './textures.js';
import { makeMaterials } from './materials.js';
import { buildArch, CEIL, CUT } from './arch.js';
import { buildPlaces } from './places.js';
import { buildTeto } from './teto.js';
import { makeScreen, makeBeams, FloorReflection, Post } from './fx.js';
import { Rig } from './camera.js';
import { ROOF, roofTurn, makeSky } from './roof.js';
import { buildPalco } from './palco.js';
import { buildPublico } from './publico.js';
import { buildFachada, FACHADA } from './fachada.js';

export async function createWorld({ canvas, venue } = {}) {
  if (!canvas || !venue || !Array.isArray(venue.places)) throw new Error('createWorld: informe { canvas, venue }.');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  } catch (err) {
    throw new Error('WebGL indisponível neste navegador/dispositivo: ' + (err && err.message ? err.message : err));
  }
  const gl = renderer.getContext();
  if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) { renderer.dispose(); throw new Error('WebGL indisponível: contexto perdido.'); }
  let software = false;
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); software = /swiftshader|llvmpipe|software/i.test(ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''); } catch { /* sem a extensão */ }
  try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('700 54px Inter'), new Promise((r) => setTimeout(r, 400))]); } catch { /* fonte opcional */ }

  renderer.setPixelRatio(1); renderer.autoClear = false; renderer.info.autoReset = false;
  renderer.setClearColor(0x020304, 1); renderer.toneMapping = THREE.NoToneMapping;
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
  renderer.clippingPlanes = [clipPlane];

  // ------------------------------------------------------------ uniformes compartilhados
  const U = {
    time: { value: 0 }, mapMix: { value: 0 }, refl: { value: null }, reflVP: { value: new THREE.Matrix4() }, reflK: { value: 1 },
    noise: { value: null }, state: { value: null }, stateW: { value: 1 }, lampCol: { value: new THREE.Color(1.0, 0.6, 0.32).multiplyScalar(1.7) },
    beamK: { value: 1 }, corner: { value: 0 }, bloom: { value: 0.16 }, exposure: { value: 0.6 }, vignette: { value: 0.85 },
    palette: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    // teto retrátil (cúpula): giro da metade móvel (cx, cz, cos, sin), poça de luar (cx, cz, rIn, abertura) / (eu.x, eu.z, lado, ângulo aberto) e ganho do céu
    roofRot: { value: new THREE.Vector4(venue.ring.x, venue.ring.z, 1, 0) }, roofA: { value: new THREE.Vector4(venue.ring.x, venue.ring.z, venue.ring.rIn, 0) }, roofB: { value: new THREE.Vector4(0, 1, 0, 0) }, skyK: { value: 1 },
    // modo dia/noite (0 = noite, 1 = dia), cor do "papel" do fundo no mapa de dia, gradação final e limiar do bloom
    day: { value: 0 }, paper: { value: new THREE.Color(1.5, 1.52, 1.56) }, tint: { value: new THREE.Color(0.86, 1.0, 1.1) }, bloomThr: { value: 0.85 },
    // cena de luz (fitas do teto, lasers, lentes das cabeças móveis e feixes): tom principal (A) e secundário (B).
    // Atualizados uma vez por quadro em stepScene(); os shaders só leem (nada de custo por objeto na CPU).
    sceneA: { value: new THREE.Color(0xff3cd2) }, sceneB: { value: new THREE.Color(0xc040ff) },
    // câmera do lado de fora (abertura na rua: 1; no salão e no mapa: 0) e corte de maquete (0..1), para a fachada e a cúpula;
    // altura do corte de maquete (a cúpula se corta por ele, não pelo plano do salão) e quanto a cúpula desce vista de fora
    out: { value: 0 }, cut: { value: 0 }, clipN: { value: 1000 }, domeDrop: { value: 0 },
    // cúpula vista da rua = esfera da maquete (materials.js): quanto (0..1), centro e raio da esfera (mundo) e a casca real
    // (raio, centro y, raio do apoio da fixa e da móvel), para levar uma na outra sem depender do pé-direito
    domeK: { value: 0 }, domeC: { value: new THREE.Vector4() }, domeS: { value: new THREE.Vector4() },
  };

  // ------------------------------------------------------------ cena
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020304);
  scene.fog = new THREE.FogExp2(0x07141b, 0.0072);
  const envRT = makeEnvironment(renderer);
  scene.environment = envRT.texture; scene.environmentIntensity = 0.55;

  const T = { noise: makeNoise(), sign: makeSign(), shelf: makeShelf(), marquee: makeMarquee(), logo: makeLogo(), onyx: makeOnyx(), wall: makeWallTextures(CEIL), lightmap: null };
  U.noise.value = T.noise;
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true; U.refl.value = black;

  // o mapa de luz precisa saber onde ficam os lugares; os materiais precisam do mapa de luz
  const prePlaces = venue.places.map((p) => ({ cx: p.x, cz: p.z, isLounge: p.kind !== 'mesa4' && p.kind !== 'mesa6' }));
  T.lightmap = makeLightmap(venue, prePlaces); T.ao = makeFloorAO(venue);
  const M = makeMaterials(T, U);
  const arch = buildArch(venue, M);
  buildTeto(venue, arch, M, U); // forro com LED, caixas de delay e placas (antes de finalize: usa arch.G)
  const P = buildPlaces(venue, arch, M, U);
  buildPalco(venue, arch, U, T); // telão de 4 faces, cubos de LED, cabeças móveis, line arrays e lasers (antes do finalize)
  arch.finalize();
  scene.add(arch.group, P.group);
  const pub = buildPublico(venue, arch, U); scene.add(pub.group); // público, bartenders, vitrines e TVs do bar central
  const screen = makeScreen(arch.anchors.screen, T.logo, U); scene.add(screen);
  const beams = makeBeams(arch.beams, U); scene.add(beams);
  const sky = makeSky(U, CEIL); scene.add(sky); // céu: pelo furo do teto e, na abertura, sobre a cidade
  // fachada, rua e prédios em volta (fachada.js). A cúpula e o chão externo saem do grupo do salão: na abertura (câmera na
  // rua) o salão inteiro fica escondido — não aparece atrás da fachada e não custa nada —, mas eles continuam à vista.
  const fac = buildFachada(venue, U); scene.add(fac.group);
  { const dm = fac.F.dome(), a = venue.ring.rOut + ROOF.OVERLAP, yB = CEIL + ROOF.LEAF_Y, h = ROOF.RISE, Rs = (a * a + h * h) / (2 * h), cy = yB + h - Rs, R2 = Rs + ROOF.NEST;
    U.domeC.value.set(dm.c.x, dm.c.y, dm.c.z, dm.r); U.domeS.value.set(Rs, cy, a, Math.sqrt(R2 * R2 - (yB - cy) ** 2)); }
  const domeG = new THREE.Group(); domeG.add(arch.meshes.leaves); scene.add(domeG);
  scene.add(arch.ground);

  // ------------------------------------------------------------ luzes reais (4) + hemisférica de preenchimento
  const KEY_K = 430;
  const hemi = new THREE.HemisphereLight(0x2c5a70, 0x1c120c, 0.2);
  const fz = venue.stage.focus[1];
  // (alturas relativas ao forro: com o pé-direito de 9,2 m elas eram 8,6 / 6,4 / 7,4 m)
  const keyL = new THREE.SpotLight(0xffc49a, KEY_K, 70, 0.7, 0.9, 1.5); keyL.position.set(-9.5, CEIL - 0.6, fz); keyL.target.position.set(-26.5, 1.5, fz);
  const screenL = new THREE.PointLight(0x40c8ff, 300, 80, 1.6); screenL.position.set(-21.5, CEIL - 2.8, fz);
  const barInfo = arch.anchors['bar-central:info'] || { x: 14.7, z: 5, h: 0 };
  // luz fria das vitrines (no vídeo o bar central não tem luz quente). Foco para baixo (cone de 80°), não ponto: como
  // ponto, 30 cm abaixo do pórtico preto, ela batia rasante na face de baixo das vigas e fazia um clarão branco estourado
  // no meio da vista do bar central e do L34. Para baixo do cone a luz no bar é a mesma; para cima ela não vai.
  const barL = new THREE.SpotLight(0xb8c8ff, 130, 34, 1.4, 0.35, 1.7);
  barL.position.set(barInfo.x, barInfo.h + 3.2, barInfo.z); barL.target.position.set(barInfo.x, barInfo.h, barInfo.z);
  const fillL = new THREE.PointLight(0xffb478, 60, 22, 1.7);
  for (const l of [hemi, keyL, keyL.target, screenL, barL, barL.target, fillL]) { l.layers.enable(1); scene.add(l); }

  // ------------------------------------------------------------ câmera, pós, reflexo
  const rig = new Rig(venue, arch, P);
  // Alvos de cor: HalfFloat (HDR) onde é confiável; no iOS/iPadOS (WebKit) usamos 8 bits em sRGB — foi lá que o mapa
  // apareceu com o piso branco estourado, e num alvo de 8 bits não há NaN/Inf nem valor acima de 1 para o bloom espalhar.
  // canvas.dataset.hdr = 'on' | 'off' (ou ?hdr=on|off na URL) força um dos caminhos para teste.
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const isIOS = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
  let hdrPref = String((canvas.dataset && canvas.dataset.hdr) || 'auto').toLowerCase();
  try { const m = /[?&]hdr=(on|off)\b/.exec(location.search); if (m) hdrPref = m[1]; } catch { /* sem location */ }
  const post = new Post(renderer, U, { hdr: hdrPref === 'on' ? true : hdrPref === 'off' ? false : !isIOS });
  const refl = new FloorReflection(U);
  const thumbCam = new THREE.PerspectiveCamera();
  let cssW = canvas.clientWidth || 1280, cssH = canvas.clientHeight || 800, dpr = 1, pxW = 2, pxH = 2, reflOn = true;
  // Qualidade adaptativa (desce E sobe). Degraus: DPR/MSAA primeiro, por último reflexo planar e bloom.
  // canvas.dataset.quality = 'low' | 'medium' | 'high' fixa um degrau; 'auto' (padrão) adapta. Em rasterizador por
  // software (telas de teste) o fps não é medida, então o modo automático fica no degrau cheio.
  const TIERS = [{ dpr: 2, msaa: 4, bloom: true, refl: true }, { dpr: 1.25, msaa: 4, bloom: true, refl: true }, { dpr: 1, msaa: 2, bloom: true, refl: true },
    { dpr: 1, msaa: 0, bloom: true, refl: true }, { dpr: 0.8, msaa: 0, bloom: false, refl: false }];
  const forced = String((canvas.dataset && canvas.dataset.quality) || 'auto').toLowerCase();
  const quality = { tier: forced === 'low' ? TIERS.length - 1 : forced === 'medium' ? 2 : 0, acc: 0, n: 0, warm: 0, good: 0, ups: 0 };
  const adaptive = !software && !(forced === 'low' || forced === 'medium' || forced === 'high');
  function adapt(rawDt) {
    if (!adaptive || rawDt > 0.25) return;
    if (quality.warm < 1.5) { quality.warm += rawDt; return; }
    quality.acc += rawDt; quality.n++;
    if (quality.acc < 2) return;
    const avg = (quality.acc / quality.n) * 1000; quality.acc = 0; quality.n = 0;
    if (avg > 40 && quality.tier < TIERS.length - 1) { quality.tier++; quality.good = 0; applySize(); }
    else if (avg < 13 && quality.tier > 0 && quality.ups < 3) { if (++quality.good >= 5) { quality.tier--; quality.ups++; quality.good = 0; applySize(); } }
    else quality.good = 0;
  }
  function applySize() {
    const tier = TIERS[quality.tier], small = Math.min(cssW, cssH) < 520;
    const cap = Math.min(tier.dpr, small ? 1.5 : 2);
    dpr = Math.min(window.devicePixelRatio || 1, cap);
    dpr = Math.min(dpr, Math.sqrt(2.8e6 / Math.max(1, cssW * cssH))); // teto de pixels
    dpr = Math.max(dpr, Math.min(0.75, tier.dpr));
    pxW = Math.max(2, Math.round(cssW * dpr)); pxH = Math.max(2, Math.round(cssH * dpr));
    renderer.setSize(pxW, pxH, false);
    post.msaa = tier.msaa; post.bloomOn = tier.bloom; reflOn = tier.refl;
    refl.setSize(pxW, pxH, post.type, post.colorSpace);
    rig.resize(cssW, cssH);
  }

  // ------------------------------------------------------------ teto retrátil (estado + animação)
  const roofSt = { open: 0, target: 0, moving: false, from: 0, s: 0, dur: 1, resolve: null };
  function applyRoof() {
    const o = roofSt.open, t = roofTurn(venue.ring, o); // a metade móvel da cúpula gira por cima da fixa
    U.roofRot.value.set(venue.ring.x, venue.ring.z, Math.cos(t.al), Math.sin(t.al));
    U.roofA.value.w = o; U.roofB.value.set(t.F.eu[0], t.F.eu[1], t.F.s, t.th);
  }
  function settleRoof() { const r = roofSt.resolve; roofSt.resolve = null; if (r) r(); }
  function stepRoof(dt) {
    if (!roofSt.moving) return;
    if (roofSt.fresh) { roofSt.fresh = false; return; } // o relógio começa no primeiro quadro depois do pedido
    roofSt.s = Math.min(1, roofSt.s + dt / roofSt.dur);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * roofSt.s); // parte e chega devagar
    roofSt.open = roofSt.s >= 1 ? roofSt.target : lerp(roofSt.from, roofSt.target, e);
    applyRoof();
    if (roofSt.s >= 1) { roofSt.moving = false; settleRoof(); }
  }
  applyRoof();

  // ------------------------------------------------------------ dia / noite (estado + animação)
  const DAY_MS = 1800;
  const daySt = { value: 0, target: 0, moving: false, from: 0, s: 0, dur: 1, resolve: null, fresh: false };
  const NIGHT_BG = new THREE.Color(0x020304), NIGHT_FOG = new THREE.Color(0x07141b), DAY_FOG = new THREE.Color(0.5, 0.53, 0.56);
  const NIGHT_TINT = new THREE.Color(0.86, 1.0, 1.1), DAY_TINT = new THREE.Color(1.0, 1.0, 1.0), DAY_BG_IN = new THREE.Color(0.32, 0.36, 0.4);
  // na rua: névoa leve da cidade (de noite azul-acinzentada, de dia o azul claro do horizonte)
  const OUT_FOG_N = new THREE.Color(0.028, 0.03, 0.04), OUT_FOG_D = new THREE.Color(0.55, 0.64, 0.75);
  function settleDay() { const r = daySt.resolve; daySt.resolve = null; if (r) r(); }
  function stepDay(dt) {
    if (!daySt.moving) return;
    if (daySt.fresh) { daySt.fresh = false; return; }
    daySt.s = Math.min(1, daySt.s + dt / daySt.dur);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * daySt.s);
    daySt.value = daySt.s >= 1 ? daySt.target : lerp(daySt.from, daySt.target, e);
    if (daySt.s >= 1) { daySt.moving = false; settleDay(); }
  }

  // ------------------------------------------------------------ estado visual por vista
  const tmp = new THREE.Vector3(), c0 = new THREE.Color(), c1 = new THREE.Color(), c2 = new THREE.Color();
  let showAll = false; // compilação inicial: tudo à vista para compilar os shaders do salão mesmo abrindo na rua
  const DOME_Y = CEIL + ROOF.LEAF_Y; // apoio da cúpula (por dentro)
  function applyView(cam, mapMix, cut, pose, corner = 0, out = 0) {
    const seat = pose && pose.seat; U.corner.value = corner;
    U.mapMix.value = mapMix; U.out.value = out; U.cut.value = cut;
    const day = daySt.value; U.day.value = day;
    const cutT = smoothstep(0.1, 0.92, cut), clipN = cutT <= 0 ? 1000 : lerp(CEIL + 6, CUT, cutT); // corte de maquete
    // Vista de fora, a fachada é mais baixa que o salão: o salão é cortado rente ao topo dela (de fora nada dele aparece por
    // cima da cornija) e a cúpula desce e pousa no corte. Com a câmera já sobre o prédio e descendo para dentro, o corte sobe
    // com ela e termina acima do forro antes de ela passar do pé-direito (o forro entra de lado, sem piscar).
    // O corte e a cúpula seguem a POSIÇÃO da câmera (lw, y), não o "out" do voo: atravessando a fachada (rig.fly.cross) o
    // lado de fora vale até a câmera passar a linha da fachada e descer ao pé-direito, sem salto de um quadro para o outro.
    let clipS = clipN;
    const lw = rig.F.local(cam.position).w; // distância da câmera à linha da fachada (> 0: na frente, na rua)
    // (no voo que atravessa, o lado de fora só começa a valer a 3 m da linha da fachada: lá no fundo do salão, por cima do
    // forro, o corte e a cúpula ficam como de dentro — senão a cúpula descia até a altura da câmera, uma caixa preta na tela)
    const crossing = !!(rig.fly && rig.fly.cross), gate = crossing ? Math.max(out, smoothstep(-3, 0, lw)) : out;
    const inK = smoothstep(0, -3, lw) * smoothstep(CEIL + 4.5, CEIL - 0.1, cam.position.y);
    if (gate > 0.001 && !showAll) clipS = Math.min(clipN, lerp(CEIL + 6, lerp(FACHADA.TOPO, CEIL + 0.4, inK) + 0.01, gate));
    clipPlane.constant = clipS;
    // vista da rua a cúpula é a esfera da maquete (posição e raio medidos, materials.js); entrando no salão ela volta, aos
    // poucos e pela posição da câmera, a ser a casca real. A parte que ainda é a casca real desce com o corte do salão.
    // Só vira a esfera da maquete depois que a câmera passa para a frente da linha da fachada (lw > 0): atrás dela (dentro
    // do tambor, no alto da vista dos bares ou no voo que sai do salão) a cúpula continua a casca real, sem o salto para a
    // esfera vista por dentro (um hemisfério preto). No voo de/para a rua a troca vai de 0,5 m atrás a 6 m à frente da fachada.
    const domeK = showAll ? 0 : gate * (1 - inK) * smoothstep(-0.5, 6.0, lw); U.domeK.value = domeK;
    const drop = Math.max(0, CEIL - 0.45 - clipS); U.domeDrop.value = drop;
    // voo da rua para uma vista do salão sem atravessar a fachada (abertura → bares, mapa, níveis): no fim dele a cúpula não
    // aparece (a câmera fica acima do forro, sem teto). Em vez de sumir de uma vez quando o "lado de fora" acaba, ela é
    // fatiada de cima para baixo (só ela: U.clipN só vale para a cúpula) enquanto o lado de fora vai de 0,4 a 0,06
    const fl0 = rig.fly, sweep = !showAll && !!fl0 && !crossing && Math.max(fl0.from.out || 0, fl0.to.out || 0) > 0.5;
    const domeBase = lerp(DOME_Y - drop, 0, domeK), domeTop = lerp(DOME_Y + ROOF.RISE + ROOF.NEST + 0.3 - drop, U.domeC.value.y + U.domeC.value.w + 0.1, domeK);
    const clipD = sweep ? Math.min(clipN, lerp(domeTop, domeBase - 0.4, smoothstep(0.4, 0.06, out))) : clipN; U.clipN.value = clipD;
    const above = cam.position.y > CEIL - 0.1, rigOn = !above && cut < 0.5;
    // câmera na rua: o salão fica escondido (só a cúpula aparece por cima da fachada)
    const street = out > 0.999 && !showAll;
    arch.group.visible = P.group.visible = pub.group.visible = screen.visible = !street;
    arch.rig.visible = rigOn; arch.ceilG.visible = !above; // treliças, forro e teto fixo
    domeG.visible = (rigOn || out > 0.01 || (crossing && lw > -0.5)) && clipD > domeBase; sky.visible = rigOn || out > 0.001; // cúpula: até o corte passar do apoio
    // de dentro (ou de trás da linha da fachada, abaixo do forro: a vista dos bares, de fora pelo leste) nada de fora aparece,
    // a não ser pelo teto aberto
    // rua (0..1): volumes altos da rua (anexo, oitão, torres por cima do salão) só existem com a câmera na frente da fachada
    // e abaixo do topo dela (as vistas da maquete são de 1,2 a 2,1 m); subindo para passar por cima, eles afundam antes
    const rua = showAll ? 1 : smoothstep(-0.5, 2.0, lw) * (1 - smoothstep(FACHADA.TOPO + 0.5, FACHADA.TOPO + 3.0, cam.position.y));
    // voo que atravessa a fachada: com a câmera por cima dela e o lado de dentro valendo, o topo da marquise e a laje se
    // dissolvem (de perto, de cima, eles enchiam a tela de uma cunha escura); entram e saem com o voo, sem pulo no fim
    // (também no voo que sai da rua por cima da fachada sem atravessá-la, como o da abertura para os bares, vistos do leste)
    const fl = rig.fly, streetFly = !!fl && (crossing || Math.max(fl.from.out || 0, fl.to.out || 0) > 0.5), ft = streetFly ? fl.t : 0;
    const top = streetFly ? (crossing ? 1 - out : 1) * smoothstep(FACHADA.TOPO + 0.5, FACHADA.TOPO + 2.5, cam.position.y) * smoothstep(0, 0.15, ft) * (1 - smoothstep(0.8, 0.97, ft)) : 0;
    fac.apply({ inside: !above && (arch.inside(cam.position.x, cam.position.z) || lw < -0.5), roofOpen: roofSt.open, cut, rua, top });
    beams.visible = !street && cut < 0.6 && daySt.value < 0.97; U.beamK.value = (1 - smoothstep(0.1, 0.6, cut)) * (1 - 0.93 * daySt.value);
    pub.apply(cam, mapMix, cut, pose);
    const capO = smoothstep(0.7, 1, cut) * 0.95; M.cap.opacity = capO; arch.meshes.cap.visible = capO > 0.01;
    const ro = roofSt.open; // teto aberto: um toque de luar no ambiente e um pouco menos de névoa
    hemi.intensity = lerp(lerp(0.2 + 0.09 * ro, 2.4, mapMix) + 1.2 * day, 0.35 + 1.1 * day, out);
    scene.fog.density = lerp(lerp(0.0072 * (1 - 0.16 * ro), 0.0006, smoothstep(0, 0.7, Math.max(mapMix, cut))) * (1 - 0.85 * day), 0.0034 * (1 - 0.55 * day), out);
    scene.fog.color.copy(NIGHT_FOG).lerp(DAY_FOG, day); c1.copy(OUT_FOG_N).lerp(OUT_FOG_D, day); scene.fog.color.lerp(c1, out);
    // fundo: de noite quase preto; de dia, "papel" claro na vista de cima (e cinza-azulado por trás do corte nas internas)
    c0.copy(DAY_BG_IN).lerp(U.paper.value, smoothstep(0.3, 0.9, mapMix)); scene.background.copy(NIGHT_BG).lerp(c0, day).lerp(c1, out);
    renderer.setClearColor(scene.background, 1);
    U.tint.value.copy(NIGHT_TINT).lerp(DAY_TINT, day); U.bloomThr.value = lerp(0.85, 2.4, day);
    scene.environmentIntensity = lerp(0.55, 0.8, mapMix);
    U.reflK.value = (1 - smoothstep(0.25, 0.8, cut)) * (showAll ? 1 : 1 - out); // na rua não há piso do salão para refletir
    U.bloom.value = lerp(0.16, 0.085, mapMix) * (1 - 0.6 * day); U.vignette.value = lerp(0.85, 0.3, mapMix) * (1 - 0.75 * day); U.exposure.value = lerp(0.6, 0.66, mapMix);
    // luz de preenchimento: acompanha a câmera (logo à frente e acima), como um rebatedor de fotógrafo
    cam.getWorldDirection(tmp); tmp.y = 0; if (tmp.lengthSq() < 1e-4) tmp.set(-1, 0, 0); tmp.normalize();
    // 4ª luz: no assento é um pendente quente logo acima de quem olha; nas tomadas gerais, luz de serviço alta no meio da pista
    if (seat) { fillL.position.copy(cam.position).addScaledVector(tmp, 0.4); fillL.position.y += 1.6; fillL.intensity = 7; fillL.distance = 10; }
    else if (pose && pose.light) { fillL.position.copy(pose.light.pos); fillL.intensity = pose.light.k * (pose.out ? 1 - day : 1); fillL.distance = 22; } // na rua: só de noite
    else { fillL.position.set(0.5, CEIL - 1.8, 7.5); fillL.intensity = 230 * (1 - 0.6 * mapMix) * (1 - out); fillL.distance = 40; } // na rua: apagada (atravessaria a fachada)
    // as luzes do salão não atravessam a fachada (luz pontual não tem sombra): apagam com a câmera na rua
    const io = 1 - out;
    keyL.intensity = KEY_K * (1 - 0.7 * mapMix) * io; barL.intensity = 130 * (1 - 0.5 * mapMix) * io; screenL.intensity = 300 * (1 - 0.6 * mapMix) * io;
  }
  // Cenas de luz como nos vídeos da casa: magenta/roxo (festa), verde e azul/violeta (casa em montagem). Cada cena
  // fica HOLD s parada; na troca (FADE s) as cores se cruzam (pesos 1 − s e s, sem buraco no meio) com um vale raso de
  // brilho (mínimo ~65%), para a troca se ler como troca de cena sem a casa apagar nem passar por branco.
  // As cenas têm a luminância (Y) parecida — o verde puro e o azul puro enganam: com a mesma intensidade de canal, o
  // verde dá ~3,5× a luminância do azul. Magenta Y ≈ 0,29/0,22, verde ≈ 0,33/0,32, azul ≈ 0,25/0,23.
  const CENA = { HOLD: 11.5, FADE: 2.5, DIP: 0.35 };
  const CENAS = [
    [new THREE.Color(0xff3cd2), new THREE.Color(0xc040ff)],                                       // magenta / roxo
    [new THREE.Color(0x14ff4c).multiplyScalar(0.46), new THREE.Color(0x26ffb0).multiplyScalar(0.43)], // verde / verde-água
    [new THREE.Color(0x2c58ff).multiplyScalar(1.7), new THREE.Color(0x8e3cff).multiplyScalar(1.4)],   // azul / violeta
  ];
  let sceneLock = null, sceneFade = 0; // índice fixo e fração da troca para a próxima (teste) ou null = ciclo automático
  function stepScene(t) {
    const per = CENA.HOLD + CENA.FADE, n = CENAS.length;
    let i = 0, f = 0;
    if (sceneLock !== null) { i = sceneLock; f = sceneFade; }
    else { const s = t / per, k = Math.floor(s); i = k % n; f = smoothstep(CENA.HOLD, per, (s - k) * per); }
    const a = CENAS[i], b = CENAS[(i + 1) % n], v = 1 - CENA.DIP * Math.sin(Math.PI * f), wa = (1 - f) * v, wb = f * v;
    U.sceneA.value.setRGB(a[0].r * wa + b[0].r * wb, a[0].g * wa + b[0].g * wb, a[0].b * wa + b[0].b * wb);
    U.sceneB.value.setRGB(a[1].r * wa + b[1].r * wb, a[1].g * wa + b[1].g * wb, a[1].b * wa + b[1].b * wb);
  }
  function animate(t) {
    U.time.value = t;
    stepScene(t);
    const ph = t * 0.035;
    c0.setHSL(0.56 + 0.04 * Math.sin(ph), 0.95, 0.2, THREE.SRGBColorSpace);
    c1.setHSL(0.5 + 0.06 * Math.sin(ph * 1.3 + 1.0), 1.0, 0.56, THREE.SRGBColorSpace);
    c2.setHSL(0.9 + 0.05 * Math.sin(ph * 0.7 + 2.0), 1.0, 0.6, THREE.SRGBColorSpace);
    const pal = U.palette.value; pal[0].copy(c0); pal[1].copy(c1); pal[2].copy(c2);
    screenL.color.setRGB(c1.r * 0.62 + c0.r * 0.5 + c2.r * 0.22, c1.g * 0.62 + c0.g * 0.5 + c2.g * 0.22, c1.b * 0.62 + c0.b * 0.5 + c2.b * 0.22);
    beams.userData.update(t);
  }
  const stat = { fps: 0, drawCalls: 0, triangles: 0 };
  function renderView(cam, key, w, h, out) {
    if (reflOn && U.reflK.value > 0.02) refl.render(renderer, scene, cam); else U.refl.value = black;
    const set = post.targets(key, w, h);
    renderer.setRenderTarget(set.scene); renderer.clear(); renderer.render(scene, cam);
    post.finish(set, out);
    renderer.setRenderTarget(null);
    return set;
  }
  function renderMain() {
    renderer.info.reset();
    applyView(rig.cam, rig.mapMix, rig.cut, rig.pose, rig.corner, rig.out);
    renderView(rig.cam, 'main', pxW, pxH, null);
    stat.drawCalls = renderer.info.render.calls; stat.triangles = renderer.info.render.triangles;
  }

  // ------------------------------------------------------------ laço
  let raf = 0, running = false, last = 0, time = 0, disposed = false;
  const listeners = new Set();
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const rawDt = last ? (now - last) / 1000 : 0.016; last = now;
    const dt = clamp(rawDt, 0, 0.25); time += dt;
    // o voo anda no relógio real (até 1 s por quadro): com fps baixo ele continua durando o que foi pedido
    rig.update(dt, time, clamp(rawDt, 0, 1)); stepRoof(clamp(rawDt, 0, 1)); stepDay(clamp(rawDt, 0, 1)); P.update(dt); animate(time);
    renderMain();
    stat.fps = lerp(stat.fps || 1 / Math.max(rawDt, 1e-3), 1 / Math.max(rawDt, 1e-3), 0.1);
    adapt(rawDt);
    for (const fn of listeners) { try { fn(dt, time); } catch (e) { console.error(e); } }
  }
  const shotChanged = () => { const p = rig.pose; P.setLevel(p && p.level ? p.level : null); P.setOwn(p && p.seat ? p.seat.id : null); };

  const world = {
    resize(w, h) { if (!(w > 0 && h > 0) || disposed) return; cssW = w; cssH = h; applySize(); if (!running) { rig.update(0, time); renderMain(); } },
    start() { if (running || disposed) return; running = true; last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    dispose() {
      if (disposed) return; world.stop(); disposed = true; listeners.clear(); rig.cancel(); roofSt.moving = false; roofSt.target = roofSt.open; settleRoof(); daySt.moving = false; daySt.target = daySt.value; settleDay(); // resolve o voo e o movimento do teto pendentes
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); });
      for (const k in T) { const t = T[k]; if (t && t.dispose) t.dispose(); else if (t) Object.values(t).forEach((x) => x.dispose && x.dispose()); }
      fac.dispose(); envRT.dispose(); post.dispose(); refl.dispose(); U.state.value && U.state.value.dispose(); renderer.dispose();
    },
    onFrame(fn) { if (typeof fn !== 'function') return () => {}; listeners.add(fn); return () => listeners.delete(fn); },
    flyTo(shot, opts) {
      if (disposed || typeof shot !== 'string') { console.warn('[world] flyTo: shot inválido', shot); return Promise.resolve(); }
      const r = rig.flyTo(shot, opts || {});
      if (!r) return Promise.resolve();
      shotChanged();
      if (r.immediate) { // a câmera já está na pose: resolve na hora (project/pick valem imediatamente), com ou sem laço rodando
        rig.update(0, time, 0); P.update(1); if (!running) { animate(time); renderMain(); }
        return Promise.resolve();
      }
      return r.promise;
    },
    currentShot() { return rig.shot; },
    // Teto retrátil. open: true/false ou 0..1. Resolve ao chegar ou ao ser substituída por outra chamada; nunca rejeita.
    setRoof(open, opts) {
      try {
        let tgt = open === true ? 1 : open === false ? 0 : Number(open);
        if (!isFinite(tgt)) { console.warn('[world] setRoof: valor inválido', open); return Promise.resolve(); }
        tgt = clamp(tgt, 0, 1);
        const o = opts && typeof opts === 'object' ? opts : {};
        let dur = o.duration === undefined || o.duration === null ? ROOF.DURATION_MS : Number(o.duration);
        if (!isFinite(dur) || dur < 0) dur = ROOF.DURATION_MS;
        settleRoof(); // a chamada anterior (se houver) resolve aqui
        if (disposed) return Promise.resolve();
        const dist = Math.abs(tgt - roofSt.open);
        roofSt.target = tgt;
        if (o.immediate === true || dur === 0 || dist < 1e-4) {
          roofSt.open = tgt; roofSt.moving = false; applyRoof();
          if (!running) renderMain();
          return Promise.resolve();
        }
        roofSt.from = roofSt.open; roofSt.s = 0; roofSt.dur = Math.max(0.05, (dur / 1000) * dist); roofSt.moving = true; roofSt.fresh = true;
        return new Promise((res) => { roofSt.resolve = res; });
      } catch (e) { console.warn('[world] setRoof falhou', e); return Promise.resolve(); }
    },
    roof() { return { open: roofSt.open, target: roofSt.target, moving: roofSt.moving }; },
    // Modo dia/noite. on: true/false ou 0..1 (0 = noite, 1 = dia). Resolve ao chegar ou ao ser substituída; nunca rejeita.
    setDaylight(on, opts) {
      try {
        let tgt = on === true ? 1 : on === false ? 0 : Number(on);
        if (!isFinite(tgt)) { console.warn('[world] setDaylight: valor inválido', on); return Promise.resolve(); }
        tgt = clamp(tgt, 0, 1);
        const o = opts && typeof opts === 'object' ? opts : {};
        let dur = o.duration === undefined || o.duration === null ? DAY_MS : Number(o.duration);
        if (!isFinite(dur) || dur < 0) dur = DAY_MS;
        settleDay(); // a chamada anterior (se houver) resolve aqui
        if (disposed) return Promise.resolve();
        const dist = Math.abs(tgt - daySt.value);
        daySt.target = tgt;
        if (o.immediate === true || dur === 0 || dist < 1e-4) {
          daySt.value = tgt; daySt.moving = false;
          if (!running) renderMain();
          return Promise.resolve();
        }
        daySt.from = daySt.value; daySt.s = 0; daySt.dur = Math.max(0.05, (dur / 1000) * dist); daySt.moving = true; daySt.fresh = true;
        return new Promise((res) => { daySt.resolve = res; });
      } catch (e) { console.warn('[world] setDaylight falhou', e); return Promise.resolve(); }
    },
    daylight() { return { value: daySt.value, target: daySt.target, moving: daySt.moving }; },
    // Público em pé na pista (some sozinho no modo mapa). on: true/false.
    setCrowd(on) { pub.setVisible(on !== false && on !== 0); if (!running && !disposed) renderMain(); },
    crowd() { return { on: pub.visible(), people: pub.count, staff: pub.staff }; },
    mapPan(dx, dy) { if (isFinite(dx) && isFinite(dy)) rig.mapPan(dx, dy); },
    mapZoom(factor, clientX, clientY) {
      const b = canvas.getBoundingClientRect();
      rig.mapZoom(factor, isFinite(clientX) ? clientX - b.left : undefined, isFinite(clientY) ? clientY - b.top : undefined);
    },
    mapReset() { rig.mapReset(); },
    setLook(yaw, pitch) { rig.setLook(+yaw, +pitch); },
    pick(clientX, clientY) {
      const b = canvas.getBoundingClientRect(), x = clientX - b.left, y = clientY - b.top;
      if (!(x >= 0 && y >= 0 && x <= b.width && y <= b.height)) return null;
      const cam = rig.cam; tmp.set((x / b.width) * 2 - 1, -(y / b.height) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
      return P.pick(cam.position, tmp);
    },
    project(id, off) { // off = [dx, dz] em metros: desloca só o rótulo (mesas coladas no 3D, números separados no mapa)
      const r = P.byId.get(id), a = r ? r.anchor : (id === 'stage' ? arch.anchors.stage : (arch.anchors[id] && arch.anchors[id].isVector3 ? arch.anchors[id] : null));
      if (!a) return { x: 0, y: 0, visible: false };
      tmp.copy(a); if (off) { tmp.x += off[0]; tmp.z += off[1]; } tmp.project(rig.cam);
      const x = (tmp.x * 0.5 + 0.5) * cssW, y = (-tmp.y * 0.5 + 0.5) * cssH;
      return { x, y, visible: tmp.z > -1 && tmp.z < 1 && x >= 0 && x <= cssW && y >= 0 && y <= cssH };
    },
    setHover(id) { P.setHover(id ?? null); },
    setSelected(id) { P.setSelected(id ?? null); },
    setFilter(ids) { P.setFilter(ids ?? null); },
    renderThumb(shot, w, h) {
      w = Math.max(2, Math.round(w) || 320); h = Math.max(2, Math.round(h) || 200);
      const out = document.createElement('canvas'); out.width = w; out.height = h;
      const ctx = out.getContext('2d'); ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, w, h);
      if (disposed) return out;
      const pose = typeof shot === 'string' ? rig.resolve(shot, w / h, true) : null;
      if (!pose) { console.warn(`[world] renderThumb: shot desconhecido: ${shot}`); return out; }
      const ss = w * h <= 640 * 400 ? 2 : 1, W = w * ss, H = h * ss;
      thumbCam.position.copy(pose.pos); thumbCam.quaternion.copy(pose.quat); thumbCam.fov = pose.fov; thumbCam.aspect = w / h; thumbCam.near = 0.25; thumbCam.far = 600;
      thumbCam.updateProjectionMatrix(); thumbCam.updateMatrixWorld(true);
      // estado neutro só para a miniatura: sem filtro/hover/seleção; o foco de nível e o "próprio lugar" são os do shot pedido
      const halos = P.group.children.filter((o) => o.material && o.material.uniforms && o.material.uniforms.uAmt), vis = halos.map((o) => o.visible);
      halos.forEach((o) => { o.visible = false; });
      P.override({ own: pose.seat ? pose.seat.id : null, level: pose.level || null });
      const keepRefl = reflOn, keepBloom = post.bloomOn; reflOn = true; post.bloomOn = true;
      const calls = renderer.info.render.calls, tris = renderer.info.render.triangles;
      try {
        const set = post.targets('thumb', W, H);
        if (!set.out) set.out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
        applyView(thumbCam, pose.mapMix, pose.cut || 0, pose, 0, pose.out || 0);
        renderView(thumbCam, 'thumb', W, H, set.out);
        const buf = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(set.out, 0, 0, W, H, buf);
        const img = new ImageData(W, H), row = W * 4;
        for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * row, (H - y) * row), y * row);
        for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
        if (ss === 1) ctx.putImageData(img, 0, 0);
        else { const tc = document.createElement('canvas'); tc.width = W; tc.height = H; tc.getContext('2d').putImageData(img, 0, 0); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(tc, 0, 0, w, h); }
      } catch (e) { console.warn('[world] renderThumb falhou', e); }
      halos.forEach((o, i) => { o.visible = vis[i]; });
      P.override(null); reflOn = keepRefl; post.bloomOn = keepBloom;
      renderer.info.render.calls = calls; renderer.info.render.triangles = tris;
      // devolve o estado visual à câmera principal e redesenha (a tela não pode ficar com o quadro da miniatura)
      renderer.setRenderTarget(null);
      applyView(rig.cam, rig.mapMix, rig.cut, rig.pose, rig.corner, rig.out);
      return out;
    },
    snapshot() {
      if (disposed) return '';
      try { renderMain(); return canvas.toDataURL('image/jpeg', 0.82); } catch (e) { console.warn('[world] snapshot falhou', e); return ''; }
    },
    stats() { return { fps: stat.fps, drawCalls: stat.drawCalls, triangles: stat.triangles }; },
    // Cena de luz: 0 = magenta/roxo, 1 = verde, 2 = azul; null (ou sem argumento) volta ao ciclo automático.
    // fade (teste, 0..1): fração da troca da cena i para a seguinte.
    setLightScene(i, fade = 0) {
      const k = Number(i);
      sceneLock = i === null || i === undefined || !isFinite(k) ? null : ((Math.round(k) % CENAS.length) + CENAS.length) % CENAS.length;
      sceneFade = clamp(Number(fade) || 0, 0, 1);
      stepScene(time); if (!running && !disposed) renderMain();
    },
  };
  applySize();
  shotChanged();
  rig.update(0, 0); P.update(1); animate(0);
  // compila os shaders de tudo (o salão também, mesmo abrindo na rua) sem desenhar um quadro a mais; depois o primeiro quadro
  // (num alvo de cor, como no quadro de verdade: a chave do programa depende disso)
  showAll = true; applyView(rig.cam, rig.mapMix, rig.cut, rig.pose, rig.corner, rig.out);
  renderer.setRenderTarget(post.targets('main', pxW, pxH).scene); renderer.compile(scene, rig.cam); renderer.setRenderTarget(null); showAll = false;
  renderMain();
  return world;
}
