// Avisa las licitaciones del Tesoro que todavía no pasaron con un «issue» de GitHub por cada una.
// GitHub le manda el mail (y la notificación del celular, si está la app) a quien sigue el
// repositorio: es la forma de enterarse con la página cerrada sin montar un servidor.
//
// Lo corre «Actualizar y publicar» después de bajar los datos. No guarda nada: antes de crear un
// aviso mira si ya existe uno con el mismo título, así que correrlo de más no repite avisos.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=usuario/repositorio node scripts/avisar.mjs
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FILES, readJson, buildDataset } from "./armar.mjs";
import { avisosPendientes } from "./licitaciones.mjs";
import { isoInTz } from "./calculos.mjs";

export const ETIQUETA = "licitacion";

/** Crea los avisos que falten. `api(method, ruta, body)` habla con la API de GitHub. Devuelve los títulos creados. */
export async function avisar({ api, avisos, max = 3, log = console.log }) {
  if (!avisos.length) { log("Licitaciones: no hay ninguna próxima para avisar."); return []; }
  const existentes = await api("GET", `/issues?labels=${ETIQUETA}&state=all&per_page=100`);
  const titulos = new Set((Array.isArray(existentes) ? existentes : []).map((i) => i?.title));
  const creados = [];
  for (const a of avisos) {
    if (titulos.has(a.title)) continue;
    if (creados.length >= max) { log(`Licitaciones: quedan avisos para la próxima corrida (máximo ${max} por vez).`); break; }
    await api("POST", "/issues", { title: a.title, body: a.body, labels: [ETIQUETA] });
    titulos.add(a.title);
    creados.push(a.title);
    log(`Licitaciones: avisé «${a.title}».`);
  }
  if (!creados.length) log("Licitaciones: las próximas ya estaban avisadas.");
  return creados;
}

function githubApi(repo, token) {
  return async (method, ruta, body) => {
    const r = await fetch(`https://api.github.com/repos/${repo}${ruta}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "seguimiento-inversiones/3", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} en ${method} ${ruta}`);
    return r.json();
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const repo = process.env.GITHUB_REPOSITORY || "";
  const token = process.env.GITHUB_TOKEN || "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) {
    console.log("Licitaciones: sin GITHUB_REPOSITORY o GITHUB_TOKEN no se avisa nada.");
  } else {
    const [owner, name] = repo.split("/");
    const { dataset } = buildDataset(readJson(FILES.catalogo), readJson(FILES.mercado), readJson(FILES.noticias));
    const avisos = avisosPendientes(dataset.tenders?.items, isoInTz(new Date(), "America/Buenos_Aires"), { owner, sitio: `https://${owner.toLowerCase()}.github.io/${name}/` });
    // Un aviso que no sale no tiene que frenar la publicación de la página.
    avisar({ api: githubApi(repo, token), avisos }).catch((e) => { console.log(`Licitaciones: no pude avisar (${e?.message || e}).`); });
  }
}
