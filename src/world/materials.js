// Materiais PBR e os remendos de shader (reflexo planar do piso, estado por lugar, vidro com transmissão falsa).
import * as THREE from 'three';
import { LM } from './textures.js';
import { MOON_GLSL, ROOF, DOME_PECA } from './roof.js';
import { CEIL } from './arch.js';
import { makeWood, makeRug } from './moveis-tex.js';

// oclusão de contato pintada (mesmo enquadramento do mapa de luz), amostrada pela posição no mundo
const AO_GLSL = `texture2D(uAO, vec2((vWp.x - (${LM.x0.toFixed(1)})) / ${(LM.x1 - LM.x0).toFixed(1)}, 1.0 - (vWp.z - (${LM.z0.toFixed(1)})) / ${(LM.z1 - LM.z0).toFixed(1)})).r`;

// Saneamento da cor de saída (bug do iPhone: piso branco estourado no mapa). Em GPUs da Apple, pow() com base ~0 e
// divisões por ~0 viram NaN/Inf; num alvo HalfFloat isso passa pelo bloom e se espalha. Toda saída de material passa
// por aqui: NaN/Inf viram preto e o valor tem teto. \`cap\` é uma expressão GLSL (float).
const SAFE_OUT = (cap = '16.0') => `
        if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = vec3(0.0);
        outgoingLight = clamp(outgoingLight, vec3(0.0), vec3(${cap}));
        #include <opaque_fragment>`;
// Modo dia: "luzes de serviço acesas". Os materiais são escuros (casa noturna); em vez de multiplicar luzes reais, cada
// material ganha um levante difuso proporcional a uDay, sombreado como luz hemisférica (mais claro para cima).
const DAY_GLSL = (mul, add) => `
        { vec3 dUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); float dH = 0.6 + 0.4 * dot(normal, dUp);
          totalEmissiveRadiance += uDay * dH * (diffuseColor.rgb * ${typeof mul === 'string' ? mul : mul.toFixed(2)} + vec3(${typeof add === 'string' ? add : add.toFixed(3)})); }`;
// encadeia um remendo de modo dia (e o saneamento) num material padrão do three
function dayPatch(mat, U, mul, add) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    if (prev) prev(s, r);
    s.uniforms.uDay = U.day;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + DAY_GLSL(mul, add));
    if (s.fragmentShader.includes('#include <opaque_fragment>')) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', SAFE_OUT());
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.customProgramCacheKey = () => `${key}|day-${mul}-${add}`;
}

// couro caramelo/conhaque dos sofás (linear, vídeo v4_13). Na vista de cima o shader troca o tom pela cor da categoria
// (o mapa não depende do tom: o verde e o caramelo saem iguais)
export const LEATHER = new THREE.Color(0.30, 0.145, 0.045);
// couro verde-garrafa dos lounges do arco do camarote (L2–L9). Calibrado nas capturas da noite: a luz do camarote tem
// pouco verde (luminária quente, LED roxo por baixo, céu e telão ciano), então o albedo é bem mais claro que o tom visto
// e quase sem azul; de dia o shader o escurece (LEATHER_DAY_GREEN) para não virar verde-menta.
export const LEATHER_GREEN = new THREE.Color(0.075, 0.44, 0.08);
const LEATHER_DAY_GREEN = 0.68;
// cúpula por dentro: à noite, luz quente rebatida do salão (× albedo) e a cor da cena de luz (× brilho do albedo, para o
// matiz da cena aparecer: magenta, verde, azul); de dia, a tinta na luz de serviço
const DOME_WARM_K = 1.0, DOME_SCENE_K = 0.7, DOME_DAY_K = 0.6;

export function makeMaterials(T, U) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial(o);

  // ---------- piso da pista: escuro, polido, com reflexo planar borrado + mapa de luz ----------
  M.floor = std({ color: 0x0c0e11, roughness: 0.3, metalness: 0.0, emissive: 0xffffff, emissiveMap: T.lightmap, emissiveIntensity: 1.0 });
  M.floor.envMapIntensity = 0.35;
  M.floor.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uRefl: U.refl, uReflVP: U.reflVP, uReflK: U.reflK, uNoise: U.noise, uMapMix: U.mapMix, uAO: { value: T.ao }, uRoofA: U.roofA, uRoofB: U.roofB, uDay: U.day, uMapTint: { value: new THREE.Color(0.032, 0.049, 0.066) } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; uniform sampler2D uRefl; uniform sampler2D uNoise; uniform sampler2D uAO; uniform mat4 uReflVP; uniform float uReflK; uniform float uMapMix; uniform float uDay; uniform vec3 uMapTint; uniform vec4 uRoofA; uniform vec4 uRoofB;
        ${MOON_GLSL}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float fAO = ${AO_GLSL};
        float fN1 = texture2D(uNoise, vWp.xz * 0.23).g; float fN2 = texture2D(uNoise, vWp.zx * 0.037 + 0.31).g;
        // juntas de placa a cada 2,4 m (bem discretas) quebram o espelho
        vec2 fJ = abs(fract(vWp.xz / 2.4) - 0.5); float fJoint = smoothstep(0.494, 0.5, max(fJ.x, fJ.y));
        roughnessFactor = clamp(roughnessFactor * mix(0.8, 1.25, fN2) + fJoint * 0.25, 0.05, 1.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // vista de cima: o piso vira maquete iluminada (poças de luz mais vivas, base azul-petróleo, sombra de contato)
        totalEmissiveRadiance *= mix(1.0, fAO, 0.55) * (1.0 + 1.1 * uMapMix);
        totalEmissiveRadiance *= 1.0 - 0.75 * uDay; // de dia as poças de luz artificial quase somem
        totalEmissiveRadiance += uMapTint * uMapMix * (0.75 + 0.5 * fN2) * fAO * (1.0 - uDay);
        // teto aberto: poça de luar fria e fraca sob o furo (de dia: sol quente e claro). Desligada na vista de cima.
        totalEmissiveRadiance += mix(vec3(0.020, 0.036, 0.060), vec3(0.26, 0.22, 0.15), uDay) * moonPool(vWp, uRoofA, uRoofB) * (1.0 - uMapMix) * (0.8 + 0.4 * fN2) * mix(1.0, fAO, 0.5);
        // modo dia: piso claro e neutro (cimento polido); na vista de cima vira papel de planta, com sombra de contato
        totalEmissiveRadiance += uDay * mix(vec3(0.20, 0.205, 0.21) * (0.85 + 0.3 * fN2) * (1.0 - 0.35 * fJoint), vec3(1.05, 1.06, 1.08), uMapMix) * mix(1.0, fAO, 0.6);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // as luzes analíticas não são objetos visíveis: o brilho especular direto delas no piso vira um borrão; quem
          // desenha os reflexos é a passada planar (emissivos, telão, feixes)
          reflectedLight.directSpecular *= 0.12;
        }
        // reflexo planar: desligado na vista de cima (uReflK → 0 e/ou modo mapa). Lá o olhar é perpendicular ao piso:
        // 1 − n·v ≈ 0 e pow() de base ~0 dava NaN em GPUs da Apple (piso branco estourado no iPhone).
        if (uReflK > 0.01 && uMapMix < 0.97) {
          vec4 rc = uReflVP * vec4(vWp, 1.0);
          vec2 ruv = clamp(rc.xy / max(rc.w, 1e-3) * 0.5 + 0.5, vec2(-0.5), vec2(1.5));
          ruv += (vec2(fN1, texture2D(uNoise, vWp.zx * 0.19 + 0.5).g) - 0.5) * 0.014;
          float ndv = saturate(dot(normal, normalize(vViewPosition)));
          float lod = 1.0 + fN2 * 1.6 + fJoint;
          vec3 refl = textureLod(uRefl, ruv, lod).rgb * 0.6 + textureLod(uRefl, ruv, lod + 2.0).rgb * 0.4;
          float fres = 0.07 + 0.93 * pow(clamp(1.0 - ndv, 1e-4, 1.0), 3.2);
          reflectedLight.indirectSpecular += min(refl, vec3(16.0)) * fres * uReflK * (1.0 - uMapMix) * (1.12 - fN2 * 0.3) * (1.0 - fJoint * 0.6) * mix(1.0, fAO, 0.3);
        }`)
      // teto de emissão do piso: folgado nas tomadas internas, baixo na vista de cima (nunca branco estourado)
      .replace('#include <opaque_fragment>', SAFE_OUT('mix(16.0, 0.8 + 0.9 * uDay, uMapMix)'));
  };

  // ---------- pisos das plataformas (camarote/mezanino): madeira escura acetinada ----------
  M.plat = std({ color: 0x1d1611, roughness: 0.46, metalness: 0.0, emissive: 0xffffff, emissiveMap: T.lightmap, emissiveIntensity: 1.0, vertexColors: true });
  M.plat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uMapMix: U.mapMix, uNoise: U.noise, uAO: { value: T.ao }, uRoofA: U.roofA, uRoofB: U.roofB, uDay: U.day });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uMapMix; uniform float uDay; uniform sampler2D uNoise; uniform sampler2D uAO; uniform vec4 uRoofA; uniform vec4 uRoofB;' + MOON_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pk = fract(vWp.x / 0.22 + floor(vWp.z / 1.9) * 0.37); float pn = texture2D(uNoise, vec2(floor(vWp.x / 0.22) * 0.13, vWp.z * 0.05)).g;
        diffuseColor.rgb *= (0.7 + 0.6 * pn) * (1.0 - 0.5 * smoothstep(0.93, 1.0, pk));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pAO = ${AO_GLSL};
        totalEmissiveRadiance *= mix(1.0, pAO, 0.5);
        totalEmissiveRadiance += diffuseColor.rgb * 0.75 * uMapMix * pAO;
        totalEmissiveRadiance *= 1.0 - 0.75 * uDay;
        totalEmissiveRadiance += mix(vec3(0.016, 0.030, 0.050), vec3(0.22, 0.18, 0.12), uDay) * moonPool(vWp, uRoofA, uRoofB) * (1.0 - uMapMix);
        // modo dia: madeira clara; na vista de cima, um tom abaixo do piso (lê o desnível como na planta)
        totalEmissiveRadiance += uDay * mix(diffuseColor.rgb * 9.0 + vec3(0.06, 0.05, 0.04), vec3(0.80, 0.78, 0.74) * (0.9 + 0.2 * pn), uMapMix) * mix(1.0, pAO, 0.5);`)
      .replace('#include <opaque_fragment>', SAFE_OUT('mix(16.0, 0.8 + 0.9 * uDay, uMapMix)'));
  };

  M.wall = std({ color: 0xffffff, map: T.wall.map, emissive: 0xffffff, emissiveMap: T.wall.emissive, emissiveIntensity: 1.15, roughness: 0.78, metalness: 0.05 });
  M.dark = std({ vertexColors: true, roughness: 0.62, metalness: 0.12 });
  M.metal = std({ vertexColors: true, roughness: 0.34, metalness: 1.0 });
  M.gloss = std({ vertexColors: true, roughness: 0.14, metalness: 0.3 });
  // Marcas no uv (arch.js): u = 2 casas brancas do xadrez do palco, que esmaecem no mapa (de cima, e de dia ainda mais,
  // o xadrez era a área mais chamativa da planta; no 3D o contraste continua o mesmo); u = 3 tubos de inox do corrimão,
  // que à noite ganham um brilho fraco na cor da cena, mais forte de quina (reflexo da luz da casa, como no vídeo v4_1)
  M.gloss.onBeforeCompile = (s) => {
    s.uniforms.uMapMix = U.mapMix; s.uniforms.uSceneA = U.sceneA;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vChk; varying float vInox;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChk = step(1.5, uv.x) * step(uv.x, 2.5); vInox = step(2.5, uv.x);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vChk; varying float vInox; uniform float uMapMix; uniform vec3 uSceneA;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.8 * vChk * uMapMix;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vInox > 0.5) {
          float iF = pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 1e-4, 1.0), 2.0);
          vec3 iC = uSceneA / max(max(uSceneA.r, max(uSceneA.g, uSceneA.b)), 1e-3);
          totalEmissiveRadiance += (vec3(0.035) + iC * 0.025 + (vec3(0.07) + iC * 0.11) * iF) * (1.0 - uDay);
        }`);
  };
  M.gloss.customProgramCacheKey = () => 'gloss-xadrez';
  M.ceil = new THREE.MeshLambertMaterial({ color: 0x050607, vertexColors: true }); // sem especular: a luz de serviço rente ao teto abria um clarão marrom // teto fixo + aro de aço fosco (mais claro pela cor do vértice)
  // cúpula do teto retrátil: a metade móvel (aExtra.x = 1) gira no vértice em torno do eixo do círculo
  // (uRoofRot = centro x, z, cos, sen); fitas de LED por aExtra.y (mod DOME_PECA; >= DOME_PECA = peça que não é casca)
  // Vista de fora (uOut): a face de fora (o verso das faces, que olham para dentro) é branca-gelo, como na maquete, e a de
  // dentro, vista pela abertura, pega o brilho da cena de luz do salão. A fachada é mais baixa que o salão: vista de fora a
  // cúpula desce (uDomeDrop, index.js) e pousa no corte do salão, logo atrás da cornija. Ela se corta só pelo corte de
  // maquete (uClipN), não pelo plano do salão (que de fora fica rente ao topo da fachada).
  M.roof = std({ vertexColors: true, roughness: 0.62, metalness: 0.35, side: THREE.DoubleSide });
  M.roof.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uRoofRot: U.roofRot, uOut: U.out, uDomeDrop: U.domeDrop, uClipN: U.clipN, uSceneA: U.sceneA, uSceneB: U.sceneB, uDomeK: U.domeK, uDomeC: U.domeC, uDomeS: U.domeS });
    const yB = (CEIL + ROOF.LEAF_Y).toFixed(3);
    // Vista da rua (uDomeK), a casca real é levada para a esfera da maquete (uDomeC = centro e raio): cada ponto mantém a
    // fração do raio do apoio (r/a) e a altura em relação à casca (nervuras, aro); o apoio vai para a altura do patamar
    // (y = 0), sempre escondido atrás da fachada. As normais giram junto. Não depende do pé-direito (CEIL) nem da flecha.
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aExtra; uniform vec4 uRoofRot; uniform float uDomeDrop; uniform float uDomeK; uniform vec4 uDomeC; uniform vec4 uDomeS; varying float vGlow; varying float vRise; varying float vOutN; varying float vWy;\nvec2 roofRot(vec2 p){ return vec2(uRoofRot.z * p.x - uRoofRot.w * p.y, uRoofRot.w * p.x + uRoofRot.z * p.y); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 nC = objectNormal;
        if (aExtra.x > 0.5) objectNormal.xz = roofRot(objectNormal.xz);
        vec3 dN0 = objectNormal, dP = position;
        if (aExtra.x > 0.5) dP.xz = uRoofRot.xy + roofRot(dP.xz - uRoofRot.xy);
        vec3 dMap = dP;
        if (uDomeK > 0.0005) {
          // da rua a cúpula é a da maquete: FECHADA (a metade móvel volta ao lugar: posição e normal sem o giro, mesmo com o
          // teto aberto lá dentro) e as duas metades na MESMA esfera (a fixa só 3 cm para dentro, sem degrau no topo)
          float mv = step(0.5, aExtra.x), Rsh = uDomeS.x + mv * ${ROOF.NEST.toFixed(3)}, aa = mix(uDomeS.z, uDomeS.w, mv), Rt = uDomeC.w - (1.0 - mv) * 0.03;
          vec2 dq = position.xz - uRoofRot.xy; float r = length(dq); vec2 e2 = r > 1e-4 ? dq / r : vec2(1.0, 0.0);
          float ysh = uDomeS.y + sqrt(max(Rsh * Rsh - r * r, 0.0)), rRim = sqrt(max(Rt * Rt - uDomeC.y * uDomeC.y, 0.0)), rp = r / aa * rRim;
          dMap = vec3(uDomeC.x + e2.x * rp, uDomeC.y + sqrt(max(Rt * Rt - rp * rp, 0.0)) + (position.y - ysh), uDomeC.z + e2.y * rp);
          objectNormal = normalize(mix(objectNormal, nC, uDomeK));
          // cinta, vigas, aba, trilho e fita (tudo que não é casca: aExtra.y >= DOME_PECA, marcado em buildDome) recuam para
          // dentro: de fora a esfera fica lisa como na maquete, sem as faces das vigas aflorando entre os vértices da casca.
          // A casca não recua (ela é a esfera da maquete).
          dMap -= normalize(dMap - uDomeC.xyz) * 0.3 * step(${(DOME_PECA - 0.5).toFixed(1)}, aExtra.y);
          float dA = (asin(clamp(rp / Rt, -1.0, 1.0)) - asin(clamp(r / Rsh, -1.0, 1.0))) * uDomeK, ca = cos(dA), sa = sin(dA);
          vec3 E = vec3(e2.x, 0.0, e2.y); float ne = dot(objectNormal, E), ny = objectNormal.y;
          objectNormal = objectNormal - E * ne - vec3(0.0, ny, 0.0) + E * (ne * ca + ny * sa) + vec3(0.0, ny * ca - ne * sa, 0.0);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nif (aExtra.x > 0.5) transformed.xz = uRoofRot.xy + roofRot(transformed.xz - uRoofRot.xy);\nvGlow = mod(aExtra.y, ${DOME_PECA.toFixed(1)}); vRise = clamp((transformed.y - ${yB}) / ${ROOF.RISE.toFixed(2)}, 0.0, 1.0);\nvOutN = dot(normalize(dN0), normalize(transformed - vec3(uRoofRot.x, ${yB} - 22.0, uRoofRot.y)));\ntransformed.y -= uDomeDrop;\ntransformed = mix(transformed, dMap, uDomeK);\nvWy = (modelMatrix * vec4(transformed, 1.0)).y;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vRise; varying float vOutN; varying float vWy; uniform float uOut; uniform float uDomeK; uniform float uClipN; uniform vec3 uSceneA; uniform vec3 uSceneB;')
      .replace('#include <clipping_planes_fragment>', 'if (vWy > uClipN) discard;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat oW = (gl_FrontFacing ? step(0.25, vOutN) : 1.0) * smoothstep(0.0, 0.6, max(uOut, uDomeK)); // branco por fora (também quando já é a esfera da maquete, vista da frente da fachada, mesmo antes de o voo trocar o lado de fora) (a face de fora das nervuras também: nada de risco); por dentro continua escura\ndiffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.64, 0.66, 0.69), vec3(0.83, 0.845, 0.86), vRise), oW);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, oW);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, oW);')
      // por dentro, vista de fora pela abertura: o salão (escondido) "acende" a cúpula com a cor da cena, mais embaixo
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * mix(0.22, 1.0, vGlow);\nif (gl_FrontFacing) totalEmissiveRadiance += (1.0 - oW) * uOut * mix(uSceneA, uSceneB, vRise) * mix(0.16, 0.05, vRise) * (1.0 - 0.75 * uDay);')
      // face de fora: de noite um branco frio e baixo (luar), mais claro no alto; de dia, luz do céu
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        if (oW > 0.001) { vec3 dUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); float upk = 0.55 + 0.45 * abs(dot(normal, dUp));
          totalEmissiveRadiance = mix(totalEmissiveRadiance, diffuseColor.rgb * (mix(vec3(0.09, 0.1, 0.12) * (0.55 + 0.7 * vRise), vec3(3.55, 3.45, 3.6), uDay) * upk), oW); }`);
  };
  M.roof.customProgramCacheKey = () => 'roof-out';
  M.emis = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // u = 5 (MAP_FADE_UV em arch.js): peça acesa que some no mapa (a linha vermelha do pé do mezanino, no camarote, não
  // vira um risco sobre as cores das categorias na vista de cima)
  M.emis.onBeforeCompile = (s) => {
    s.uniforms.uMapMix = U.mapMix;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = step(4.5, uv.x) * step(uv.x, 5.5);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade; uniform float uMapMix;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - vFade * uMapMix; if (vFade * uMapMix > 0.98) discard;');
  };
  M.emis.customProgramCacheKey = () => 'emis-mapa';
  M.shelf = new THREE.MeshBasicMaterial({ map: T.shelf, color: new THREE.Color(1.7, 1.7, 1.7) });
  M.onyx = new THREE.MeshBasicMaterial({ map: T.onyx, color: new THREE.Color(1.05, 1.05, 1.05) });
  M.sign = new THREE.MeshBasicMaterial({ map: T.sign, color: new THREE.Color(1.9, 1.9, 1.9), alphaTest: 0.35 });
  M.ground = new THREE.MeshBasicMaterial({ map: T.lightmap, color: new THREE.Color(0.5, 0.5, 0.5) });
  M.ground.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uMapMix: U.mapMix, uNoise: U.noise, uDay: U.day, uPaper: U.paper, uOut: U.out });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uMapMix; uniform float uDay; uniform vec3 uPaper; uniform sampler2D uNoise; uniform float uOut;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // vista de cima: o prédio pousa numa base de maquete (halo suave em volta + malha de 5 m quase invisível)
          vec2 gq = (vWp.xz - vec2(-1.0, 0.5)) / vec2(60.0, 44.0);
          float gg = smoothstep(1.0, 0.2, length(gq));
          vec2 gr = abs(fract(vWp.xz / 5.0) - 0.5);
          float gl = smoothstep(0.486, 0.5, max(gr.x, gr.y));
          float gn = texture2D(uNoise, vWp.xz * 0.045).g;
          diffuseColor.rgb += uMapMix * gg * (vec3(0.02, 0.032, 0.042) * (0.7 + 0.6 * gn) + vec3(0.014, 0.024, 0.03) * gl);
          // modo dia: fundo claro e liso (papel), sem a grade escura
          diffuseColor.rgb = mix(diffuseColor.rgb, uPaper, uDay);
          // na rua: chão da cidade (asfalto/terra), não a base da maquete
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.01, 0.011, 0.013), vec3(0.15, 0.15, 0.155), uDay) * (0.8 + 0.4 * gn), uOut);
        }`);
  };
  M.marquee = new THREE.MeshBasicMaterial({ map: T.marquee, color: new THREE.Color(1.55, 1.55, 1.55), alphaTest: 0.4 }); // letreiro e estante do bar ao lado do palco
  dayPatch(M.wall, U, 0, 0.0); // a parede clareia pelo próprio mapa de cor (ver abaixo)
  { const prev = M.wall.onBeforeCompile; M.wall.onBeforeCompile = (s, r) => { prev(s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= 1.0 - 0.6 * uDay; totalEmissiveRadiance += uDay * (diffuseColor.rgb * 2.6 + vec3(0.07, 0.065, 0.06));`); }; M.wall.customProgramCacheKey = () => 'wall-day'; }
  dayPatch(M.dark, U, 9, 0.12); dayPatch(M.metal, U, 1.2, 0.05); dayPatch(M.gloss, U, 5, 0.06); dayPatch(M.ceil, U, 0, 0.16); dayPatch(M.roof, U, 2, 0.12);
  // cúpula por dentro (maquete): casca lisa e fosca, sem cara de vidro, que pega a cor da cena de luz do salão (à noite)
  M.roof.roughness = 0.92; M.roof.metalness = 0.0; M.roof.envMapIntensity = 0.5;
  { const prev = M.roof.onBeforeCompile, key = M.roof.customProgramCacheKey ? M.roof.customProgramCacheKey() : '';
    M.roof.onBeforeCompile = (s, r) => {
      prev(s, r); Object.assign(s.uniforms, { uDomeA: U.sceneA, uDomeB: U.sceneB, uDomeDay: U.day });
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uDomeA; uniform vec3 uDomeB; uniform float uDomeDay;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // só na face de dentro (gl_FrontFacing: de fora a cúpula é da fachada) e fora da fita da borda (vGlow)
          { float dIn = float(gl_FrontFacing) * (1.0 - vGlow); vec3 dA = diffuseColor.rgb;
            vec3 dS = mix(uDomeA, uDomeB, 0.35) * dot(dA, vec3(0.3333));
            totalEmissiveRadiance += dIn * ((dA * ${DOME_WARM_K.toFixed(2)} + dS * ${DOME_SCENE_K.toFixed(2)}) * (1.0 - uDomeDay) + dA * ${DOME_DAY_K.toFixed(2)} * uDomeDay); }`);
    };
    M.roof.customProgramCacheKey = () => `${key}|cena`; }
  M.cap = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.27, 0.33), transparent: true, opacity: 0, fog: false, depthWrite: false });

  // ---------- vidro: transmissão falsa (alfa por Fresnel, especular não atenuado) ----------
  M.glass = std({ color: 0x8fd3e6, roughness: 0.05, metalness: 0.0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  M.glass.envMapIntensity = 2.2;
  M.glass.blending = THREE.CustomBlending; M.glass.blendSrc = THREE.OneFactor; M.glass.blendDst = THREE.OneMinusSrcAlphaFactor;
  M.glass.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float gF = pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 1e-4, 1.0), 3.0);
      float gA = mix(0.10, 0.8, gF);
      vec3 gC = totalDiffuse * gA + totalSpecular * (0.35 + 0.65 * gF) + totalEmissiveRadiance;
      if (any(isnan(gC)) || any(isinf(gC))) gC = vec3(0.0);
      gl_FragColor = vec4(min(gC, vec3(16.0)), gA);`);
  };

  // ---------- móveis ----------
  // sofás canelados de couro caramelo ou verde (vídeos da casa); a cor da categoria fica na base e no mapa
  M.cushion = std({ color: 0xffffff, roughness: 0.6, metalness: 0 });
  M.cushion.envMapIntensity = 0.25; // couro semifosco: com o ambiente cheio o brilho rasante lavava o caramelo para cinza
  // mesas altas: tampo de madeira (veio na textura, metade de baixo) + tubo de aço preto (metade branca da textura × cor do vértice)
  M.table = std({ vertexColors: true, map: makeWood(), roughness: 0.52, metalness: 0.0 });
  M.stool = std({ vertexColors: true, roughness: 0.6, metalness: 0.5 });
  M.bucket = std({ vertexColors: true, roughness: 0.2, metalness: 1.0 });
  M.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1) });
  M.base = std({ vertexColors: true, roughness: 0.64, metalness: 0.0 });
  M.base.userData.rug = makeRug(); // tapete preto rajado de branco no piso dos lounges (some na vista de cima)
  // na vista de cima o estofado pega a cor da categoria (lê como o mapa impresso); de dia, pouco cinza somado (o cinza
  // desbotava o caramelo para bege)
  patchPlace(M.cushion, U, { lamp: true, mapGlow: 0.05, mapLift: 0.09, leather: true, dayMul: 1.7, dayAdd: 0.04 });
  patchPlace(M.table, U, { lamp: true, mapLift: 0.07, hideOwn: true, dayMul: 2.6 }); // em pé ao lado da própria mesa, o tampo taparia o pé do quadro
  patchPlace(M.stool, U, { lamp: true, mapLift: 0.07 }); // na vista de cima a mobília não pode sumir no preto
  patchPlace(M.bucket, U, { lamp: true, hideOwn: true }); // no assento, o balde do próprio lugar sairia gigante em primeiro plano
  patchPlace(M.base, U, { base: true });
  patchPlace(M.lamp, U, { basic: true, hideOwn: true }); // idem a luminária: de perto vira uma mancha estourada no pé do quadro
  return M;
}

// Estado por lugar (textura N×2: linha 0 = [realce, apagado, próprio, mesa vizinha escondida na vista 360°], linha 1 = cor do LED) lido no vértice.
// lamp: luminária de mesa "virtual" por instância (um ponto de luz analítico, sem custo de luz dinâmica).
function patchPlace(mat, U, { lamp = false, base = false, basic = false, hideOwn = false, leather = false, mapGlow = 0.02, mapLift = 0.0, dayMul = 6, dayAdd = 0.1 } = {}) {
  const rug = base && mat.userData.rug;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uState: U.state, uStateW: U.stateW, uMapMix: U.mapMix, uLampCol: U.lampCol, uDay: U.day });
    if (rug) s.uniforms.uRug = { value: rug };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uState; uniform float uStateW;
        ${base ? 'attribute vec2 aExtra;' : 'attribute float aPlace;'}
        ${lamp ? 'attribute vec4 aLamp; varying vec4 vLamp;' : ''}
        varying vec4 vPS; varying vec3 vPC; varying float vKind;${rug ? ' varying vec2 vRugUV;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${rug ? 'vRugUV = (modelMatrix * vec4(transformed, 1.0)).xz * 0.55;' : ''}
        float pIdx = ${base ? 'aExtra.x' : 'aPlace'};
        vPS = texture2D(uState, vec2((pIdx + 0.5) / uStateW, 0.25));
        vPC = texture2D(uState, vec2((pIdx + 0.5) / uStateW, 0.75)).rgb;
        vKind = ${base ? 'aExtra.y' : '0.0'};
        ${lamp ? 'vLamp = vec4((viewMatrix * vec4(aLamp.xyz, 1.0)).xyz, aLamp.w);' : ''}
        ${hideOwn ? 'transformed *= 1.0 - step(0.5, max(vPS.b, vPS.a)); // próprio lugar (b) ou mesa vizinha na frente da vista (a, places.js HIDE_NEAR)' : ''}
        ${base ? 'transformed *= 1.0 - step(0.5, vPS.a); // a base luminosa some junto com a mesa vizinha escondida (sobrava um quadrado aceso solto)' : ''}`);
    const pars = `#include <common>
        varying vec4 vPS; varying vec3 vPC; varying float vKind; uniform float uMapMix; uniform float uDay; uniform vec3 uLampCol;
        ${lamp ? 'varying vec4 vLamp;' : ''}${rug ? ' varying vec2 vRugUV; uniform sampler2D uRug;' : ''}`;
    if (basic) {
      s.fragmentShader = s.fragmentShader.replace('#include <common>', pars)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= (1.0 - 0.85 * vPS.g) * (1.0 - 0.45 * uMapMix);`);
      return;
    }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', pars)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${leather ? `// couro verde (G > R): de dia, com a luz de serviço neutra, desce ao tom de garrafa (ver LEATHER_GREEN)
        float gq = step(diffuseColor.r, diffuseColor.g); // 1 = couro verde
        diffuseColor.rgb *= 1.0 - ${LEATHER_DAY_GREEN.toFixed(2)} * uDay * gq;
        // na vista de cima, o estofado escuro puxado para a cor da categoria; cada gomo leva o tom puro, então o brilho é
        // o mesmo para o verde e o caramelo (antes dividia pela luminância do caramelo e o verde sairia ~2× mais escuro)
        diffuseColor.rgb = mix(diffuseColor.rgb, (vPC * 0.2 + vec3(0.136, 0.144, 0.176)) * 0.34, uMapMix);` : ''}
        ${rug ? `// piso dos lounges (vKind 3): tapete no 3D; na vista de cima volta ao tampo tingido da categoria
        float isRug = step(2.5, vKind) * (1.0 - uMapMix);
        diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uRug, vRugUV).rgb, isRug);` : ''}
        { float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); ${leather ? `
          lum *= mix(1.0, mix(0.68, ${(0.75 / (1 - LEATHER_DAY_GREEN)).toFixed(2)}, uDay), gq * (1.0 - uMapMix)); // apagado: o verde no mesmo cinza do caramelo` : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 0.55, vPS.g * 0.85); }`)
      .replace('#include <emissivemap_fragment>', base ? `#include <emissivemap_fragment>
        {
          // 0 = tampo da base, 1 = filete de LED, 2 = lateral, 3 = tapete (tampo dos lounges)
          float isLed = step(0.5, vKind) * step(vKind, 1.5);
          float on = (1.0 - 0.88 * vPS.g);
          vec3 led = vPC * (1.9 + 5.0 * vPS.r + 1.9 * uMapMix);
          led = mix(led, vec3(dot(led, vec3(0.45))), 0.4 * vPS.r); // realçado: o filete puxa para o branco
          vec3 fill = vPC * (0.035 + (0.5 + 0.9 * uMapMix) * vPS.r + 0.5 * uMapMix) * (1.0 - 0.7 * vPS.b);
          ${rug ? 'fill *= 1.0 - 0.7 * isRug; // no tapete a cor da categoria fica no filete de LED' : ''}
          vec3 e = mix(fill, led, isLed) * on;
          e = mix(e, vec3(dot(e, vec3(0.33))) * 0.6, vPS.g * 0.7);
          // tapete: os riscos brancos pegam a luz difusa da casa (um quê de emissão para não sumirem no escuro); de dia, luz de serviço
          ${rug ? 'e += isRug * diffuseColor.rgb * (0.05 + 1.4 * uDay);' : ''}
          totalEmissiveRadiance += e;
        }` + DAY_GLSL(0, 0.05) : `#include <emissivemap_fragment>
        // realce do selecionado: tinge a peça com a cor da categoria — menos o lugar de onde se olha (vista 360°: o
        // próprio sofá virava vermelho-coral em primeiro plano)
        ${leather ? `// couro verde: o roxo/rosa da categoria vezes o verde dava quase zero; tinge pelo cinza de mesmo brilho
        vec3 selC = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), gq * (1.0 - uMapMix));` : 'vec3 selC = diffuseColor.rgb;'}
        totalEmissiveRadiance += (vPC * selC * (0.9 * vPS.r * (1.0 - vPS.b)) + (vPC * ${mapGlow.toFixed(3)} + vec3(0.9, 0.95, 1.1) * ${mapLift.toFixed(3)}) * uMapMix) * (1.0 - vPS.g);` + DAY_GLSL(leather ? `mix(${dayMul.toFixed(2)}, 6.0, uMapMix)` : dayMul, leather ? `mix(${dayAdd.toFixed(3)}, 0.1, uMapMix)` : dayAdd)); // couro: no mapa de dia, o mesmo clareamento de antes
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', SAFE_OUT());
    // tampo da base: contra a luz do palco, o brilho especular rasante lavava a cor (virava uma placa esbranquiçada)
    if (base) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.15;');
    if (lamp) {
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // luminária de mesa do próprio lugar + rebatimento colorido do LED da base (vindo de baixo)
          vec3 lv = vLamp.xyz - geometryPosition; float d2 = max(dot(lv, lv), 1e-4);
          IncidentLight lampLight; lampLight.direction = lv * inversesqrt(d2);
          float on = (1.0 - 0.9 * vPS.g);
          lampLight.color = uLampCol * vLamp.w * on * (1.0 - 0.7 * uDay) / (0.35 + d2); lampLight.visible = true;
          RE_Direct(lampLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float under = saturate(0.5 - 0.5 * dot(geometryNormal, upV));
          reflectedLight.indirectDiffuse += vPC * material.diffuseColor * under * under * (0.55 + 0.8 * vPS.r) * on;
        }`);
    }
  };
  // os remendos diferem por opção: chaves de cache distintas evitam que o three reutilize o programa errado
  mat.customProgramCacheKey = () => `place-${lamp}-${base}-${basic}-${hideOwn}-${leather}-${!!rug}-${mapGlow}-${mapLift}-${dayMul}-${dayAdd}`;
}
