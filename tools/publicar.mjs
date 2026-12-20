// Publica o mapa num endereço neutro do Netlify (https://<nome>.netlify.app/), pronto para mandar no WhatsApp.
//   node tools/publicar.mjs            → publica de novo no mesmo site (ou cria o site na primeira vez)
// O token do Netlify vai no cabeçalho Authorization. Fora da sessão de nuvem (onde o proxy injeta o token),
// rode com NETLIFY_TOKEN=... no ambiente.
// O id e o nome do site ficam em tools/netlify-site.json (não é segredo) para as próximas publicações.
import { readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const STATE = path.join(ROOT, 'tools/netlify-site.json');
const API = 'https://api.netlify.com/api/v1';
const TOKEN = process.env.NETLIFY_TOKEN || 'token-injetado-pelo-proxy';
const NOMES = ['vilajk-mapa', 'mapa-vilajk', 'vilajk-mapa-imersivo', 'vilajk-mapa-3d', 'mapa-vila-jk'];

function api(method, rota, { json, file, type } = {}) {
  const args = ['-sS', '-X', method, '-H', `Authorization: Bearer ${TOKEN}`, '-H', 'User-Agent: vilajk-publicar',
    '-w', '\n%{http_code}', API + rota];
  if (json) args.push('-H', 'Content-Type: application/json', '--data-binary', JSON.stringify(json));
  if (file) args.push('-H', `Content-Type: ${type}`, '--data-binary', '@' + file);
  const out = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 64 << 20 });
  const k = out.lastIndexOf('\n'), status = Number(out.slice(k + 1)), corpo = out.slice(0, k);
  let dados = null; try { dados = JSON.parse(corpo); } catch { dados = corpo; }
  return { status, dados };
}

// 1) o site: reaproveita o salvo ou cria com o primeiro nome livre
let site = null;
try { site = JSON.parse(await readFile(STATE, 'utf8')); } catch {}
if (site) {
  // só cria outro site se o salvo não existir mais (404); qualquer outro erro para tudo, para o link não mudar
  const r = api('GET', `/sites/${site.id}`);
  if (r.status === 200) site.nome = r.dados.name;
  else if (r.status === 404) { console.log('site salvo não existe mais (404); criando outro'); site = null; }
  else throw new Error(`não consegui conferir o site salvo (${r.status}); rode de novo: ${JSON.stringify(r.dados).slice(0, 200)}`);
}
if (!site) {
  for (const nome of NOMES) {
    // se um site com esse nome já é desta conta (ex.: o arquivo de estado se perdeu), reaproveita
    const meus = api('GET', `/sites?name=${nome}&filter=all`);
    const achado = meus.status === 200 && Array.isArray(meus.dados) && meus.dados.find((x) => x.name === nome);
    if (achado) { site = { id: achado.id, nome }; break; }
    const r = api('POST', '/sites', { json: { name: nome } });
    if (r.status === 201 || r.status === 200) { site = { id: r.dados.id, nome: r.dados.name }; break; }
    if (r.status === 401 || r.status === 403) throw new Error(`Netlify recusou o token (${r.status}): ${JSON.stringify(r.dados)}`);
    console.log(`nome ${nome} indisponível (${r.status}: ${JSON.stringify(r.dados).slice(0, 160)})`);
  }
  if (!site) throw new Error('nenhum nome livre; acrescente opções em NOMES');
  await writeFile(STATE, JSON.stringify(site, null, 2) + '\n');
}
const url = `https://${site.nome}.netlify.app/`;
console.log('site:', url);

// 2) o pacote com o endereço final (a prévia do WhatsApp precisa da imagem em endereço completo)
execFileSync('node', ['build.mjs'], { cwd: ROOT, stdio: 'inherit' });
execFileSync('node', ['tools/site.mjs', '--url', url], { cwd: ROOT, stdio: 'inherit' });
// o site de teste recebe os arquivos de dist/site na raiz (o dist/vila-jk-site.zip é o pacote da equipe do site, com
// a pasta mapa/ e o LEIA-ME, e não serve para o Netlify)
const zip = path.join(ROOT, 'dist/netlify-deploy.zip');
await rm(zip, { force: true });
execFileSync('zip', ['-r', '-q', '-X', zip, '.', '-x', 'LEIA-ME.txt'], { cwd: path.join(ROOT, 'dist/site') });

// 3) publica o zip e espera ficar no ar
const d = api('POST', `/sites/${site.id}/deploys`, { file: zip, type: 'application/zip' });
if (d.status >= 300) throw new Error(`falha ao enviar (${d.status}): ${JSON.stringify(d.dados).slice(0, 400)}`);
let dep = d.dados;
for (let t = 0; t < 60 && dep.state !== 'ready'; t++) {
  if (dep.state === 'error') throw new Error('o Netlify acusou erro: ' + dep.error_message);
  execFileSync('sleep', ['2']);
  const r = api('GET', `/deploys/${dep.id}`);
  if (r.status === 200 && r.dados && r.dados.id) dep = r.dados;
  else console.log(`consulta do deploy falhou (${r.status}); tentando de novo`);
}
if (dep.state !== 'ready') throw new Error('o deploy não ficou pronto a tempo: ' + dep.state);

// 4) confere se o que está no ar é exatamente o que foi gerado
const lista = api('GET', `/deploys/${dep.id}/files`);
if (lista.status !== 200 || !Array.isArray(lista.dados)) throw new Error(`não consegui listar os arquivos do deploy (${lista.status})`);
const no_ar = lista.dados;
const sha = async (f) => createHash('sha1').update(await readFile(path.join(ROOT, 'dist/site', f))).digest('hex');
let ok = true;
for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'previa.jpg']) {
  const remoto = no_ar.find((x) => x.path === '/' + f);
  const igual = remoto && remoto.sha === await sha(f);
  if (!igual) ok = false;
  console.log(`${igual ? 'ok ' : 'ERRO'} /${f}`);
}
await rm(zip, { force: true });
console.log(`publicado: ${url} (deploy ${dep.id}, ${ok ? 'arquivos conferidos' : 'ARQUIVOS DIFERENTES'})`);
if (!ok) process.exit(1);
