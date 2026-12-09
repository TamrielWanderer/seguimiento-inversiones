// Licitaciones de letras y bonos del Tesoro Nacional.
//
// La Secretaría de Finanzas publica cada «Llamado a licitación» como una noticia en
// argentina.gob.ar, por lo general dos días hábiles antes. Acá se lee la lista de noticias, se
// abren solo los llamados que todavía no se conocen y de cada uno se sacan la fecha, el horario,
// la liquidación y los instrumentos. Todo son funciones puras sobre el texto de las páginas (sin
// red), para poder probarlas; la descarga la hace scripts/actualizar.mjs en la corrida completa.

export const SITIO = "https://www.argentina.gob.ar";
export const LISTA_URL = `${SITIO}/economia/finanzas/noticias`;
export const CRONOGRAMA_URL = `${SITIO}/economia/finanzas/licitaciones`;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES_RE = "(enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre)";
const FECHA_RE = `(\\d{1,2})\\s*(?:°|º)?\\s+de\\s+${MES_RE}\\s+(?:de\\s+|del\\s+)?(\\d{4})`;

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", deg: "°", ordm: "º", ndash: "–", mdash: "—" };

/** Texto plano de un pedazo de HTML: sin scripts, estilos ni etiquetas, con las entidades resueltas y los espacios unidos. */
export function htmlText(html) {
  return String(html ?? "")
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([A-Za-z]+);/g, (m, n) => ENTIDADES[n] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

/** «26 de noviembre de 2026» → 2026-11-26. null si no es una fecha válida. */
export function fechaEs(texto) {
  const m = String(texto ?? "").toLowerCase().match(new RegExp(FECHA_RE));
  if (!m) return null;
  const mes = MESES.indexOf(m[2] === "setiembre" ? "septiembre" : m[2]) + 1;
  const dia = Number(m[1]);
  const anio = Number(m[3]);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  if (d.getUTCMonth() !== mes - 1 || anio < 2020 || anio > 2100) return null;
  return d.toISOString().slice(0, 10);
}

/** Dirección de una noticia del sitio oficial, completa. null si apunta a cualquier otro lado. */
export function urlNoticia(href) {
  const m = String(href ?? "").trim().match(/^(?:https:\/\/www\.argentina\.gob\.ar)?(\/noticias\/[a-z0-9][a-z0-9-]{3,200})\/?$/i);
  return m ? SITIO + m[1].toLowerCase() : null;
}

/**
 * Los llamados a licitación que aparecen en la lista de noticias de Finanzas:
 * [{ url, title, pub }] (pub = fecha de publicación, si la lista la muestra), del más nuevo al más viejo.
 */
export function llamadosFromLista(html) {
  const out = [];
  const seen = new Set();
  for (const m of String(html ?? "").matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = urlNoticia(m[1]);
    const text = htmlText(m[2]);
    if (!url || seen.has(url) || !/llamado\s+a\s+licitaci[oó]n/i.test(text)) continue;
    seen.add(url);
    const at = text.search(/llamado\s+a\s+licitaci[oó]n/i);
    out.push({ url, title: limpio(text.slice(at), 160), pub: fechaEs(text) });
  }
  return out;
}

/** Texto de una sola línea, sin caracteres raros ni arrobas (para que nada de lo leído termine mencionando a alguien). */
function limpio(s, max = 200) {
  return String(s ?? "").replace(/[\u0000-\u001f<>`@\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Nombre corto del instrumento según su descripción oficial. */
export function tipoInstrumento(nombre) {
  const n = String(nombre ?? "").toUpperCase();
  const letra = /^\s*LETRA/.test(n);
  if (/DUAL/.test(n)) return letra ? "Letra dual" : "Bono dual";
  if (/VINCULAD[AO]S?\s+AL\s+D[ÓO]LAR|D[ÓO]LAR\s+LINKED/.test(n)) return letra ? "LELINK" : "Bono dólar linked";
  if (/\bCER\b/.test(n)) return letra ? "LECER" : "BONCER";
  if (/TAMAR/.test(n)) return letra ? "LETAMAR" : "Bono TAMAR";
  if (/CAPITALIZABLE/.test(n)) return letra ? "LECAP" : "BONCAP";
  if (/D[ÓO]LARES/.test(n)) return letra ? "Letra en dólares" : "BONAR";
  return letra ? "Letra" : "Bono";
}

/** Instrumentos de un llamado: [{ k: tipo, due: vencimiento, sym?: símbolo si es una reapertura }]. */
export function instrumentosFromTexto(text) {
  const out = [];
  const seen = new Set();
  const re = new RegExp(`\\b((?:LETRA|BONO|BONAR|BONTE)\\b[^;()]{0,220}?)(?:CON\\s+)?VENCIMIENTO\\s+(?:EL\\s+)?(\\d{1,2}\\s+DE\\s+[A-ZÁÉÍÓÚ]+\\s+(?:DE\\s+|DEL\\s+)?\\d{4})\\s*(?:\\(([^)]{1,80})\\))?`, "g");
  for (const m of String(text ?? "").matchAll(re)) {
    const due = fechaEs(m[2]);
    if (!due) continue;
    const sym = (m[3] || "").match(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{3,7}\b/)?.[0];
    const key = `${sym || tipoInstrumento(m[1])}|${due}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ k: tipoInstrumento(m[1]), due, ...(sym ? { sym } : {}) });
  }
  return out.slice(0, 30);
}

/**
 * Una licitación a partir de la página de su llamado.
 * { id, url, title, pub, date, from, to, settle, items } o null si no se encuentra la fecha.
 * `date` es el día en que se reciben las ofertas (T) y `settle` el de la liquidación.
 */
export function licitacionFromLlamado(html, ref = {}) {
  const text = htmlText(html);
  const url = urlNoticia(ref.url);
  if (!url) return null;
  const fecha = new RegExp(FECHA_RE, "i");
  const dia = text.match(new RegExp(`${FECHA_RE}\\s*\\(\\s*T\\s*\\)`, "i"))
    || text.match(new RegExp(`finalizar[áa][^.]{0,80}?${FECHA_RE}`, "i"))
    || text.match(new RegExp(`recepci[oó]n\\s+de\\s+(?:las\\s+)?ofertas[^.]{0,200}?${FECHA_RE}`, "i"));
  const date = dia ? fechaEs(dia[0].match(fecha)?.[0]) : null;
  if (!date) return null;
  const liq = text.match(new RegExp(`liquidaci[oó]n[^.]{0,160}?${FECHA_RE}`, "i"));
  const settle = liq ? fechaEs(liq[0].match(fecha)?.[0]) : null;
  const hora = (re) => { const m = text.match(re); return m ? `${m[1].padStart(2, "0")}:${m[2] || "00"}` : null; };
  const pub = (String(html ?? "").match(/article:published_time["'][^>]*content=["'](\d{4}-\d{2}-\d{2})/i)
    || String(html ?? "").match(/content=["'](\d{4}-\d{2}-\d{2})[^"']*["'][^>]*article:published_time/i))?.[1] || ref.pub || null;
  return {
    id: url.slice(url.lastIndexOf("/") + 1),
    url,
    title: limpio(ref.title || "Llamado a licitación", 160),
    pub: pub && pub <= date ? pub : ref.pub && ref.pub <= date ? ref.pub : null,
    date,
    from: hora(/comenzar[áa]\s+a\s+las\s+(\d{1,2})(?::(\d{2}))?/i),
    to: hora(/finalizar[áa]\s+a\s+las\s+(\d{1,2})(?::(\d{2}))?/i),
    settle: settle && settle >= date ? settle : null,
    items: instrumentosFromTexto(text),
  };
}

const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Deja una licitación con la forma y los límites que espera la página; null si no sirve. */
export function sanaLicitacion(x) {
  if (!x || !isIso(x.date)) return null;
  const url = typeof x.url === "string" && /^https:\/\/[^\s"'<>]+$/.test(x.url) ? x.url : null;
  const hhmm = (s) => (typeof s === "string" && /^\d{2}:\d{2}$/.test(s) ? s : null);
  const items = (Array.isArray(x.items) ? x.items : [])
    .filter((i) => i && typeof i.k === "string" && isIso(i.due))
    .slice(0, 30)
    .map((i) => ({ k: limpio(i.k, 40), due: i.due, ...(typeof i.sym === "string" && /^[A-Z0-9]{3,7}$/.test(i.sym) ? { sym: i.sym } : {}) }));
  return {
    id: limpio(x.id || `${x.date}-${limpio(x.title || "", 40)}`, 220),
    url,
    title: limpio(x.title || "Licitación", 160),
    pub: isIso(x.pub) ? x.pub : null,
    date: x.date,
    from: hhmm(x.from),
    to: hhmm(x.to),
    settle: isIso(x.settle) && x.settle >= x.date ? x.settle : null,
    items,
  };
}

/** Une las licitaciones que ya se conocían con las nuevas (ganan las nuevas), sin las de más de `keepDays` días, de la más vieja a la más nueva. */
export function mergeLicitaciones(prev, found, todayIso, keepDays = 60) {
  const from = new Date(Date.parse(`${todayIso}T00:00:00Z`) - keepDays * 86400000).toISOString().slice(0, 10);
  const byId = new Map();
  for (const x of [...(prev || []), ...(found || [])]) {
    const s = sanaLicitacion(x);
    if (s && s.date >= from) byId.set(s.id, s);
  }
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/**
 * Baja lo nuevo: la lista de noticias y, de los llamados que todavía no se conocen (como mucho
 * `max`), su página. `pagina(url)` devuelve el HTML. Devuelve { items, nuevos, errores, listaOk }.
 * Si la lista no se puede leer, quedan las licitaciones que ya se conocían.
 */
export async function actualizarLicitaciones({ pagina, prev = [], todayIso, max = 4, pausaMs = 1500 }) {
  const errores = [];
  const found = [];
  let refs = [];
  let listaOk = false;
  try {
    refs = llamadosFromLista(await pagina(LISTA_URL));
    listaOk = refs.length > 0;
    if (!listaOk) errores.push("la lista de noticias no trae ningún llamado a licitación");
  } catch (e) {
    errores.push(`lista de noticias: ${e?.message || e}`);
  }
  const conocidos = new Set((prev || []).map((x) => x?.url));
  // Solo llamados recientes: uno viejo ya no sirve para avisar y no vale un pedido.
  const desde = new Date(Date.parse(`${todayIso}T00:00:00Z`) - 21 * 86400000).toISOString().slice(0, 10);
  const pendientes = refs.filter((r) => !conocidos.has(r.url) && (!r.pub || r.pub >= desde)).slice(0, max);
  for (const [i, ref] of pendientes.entries()) {
    try {
      if (i > 0 && pausaMs) await new Promise((ok) => setTimeout(ok, pausaMs));
      const lic = licitacionFromLlamado(await pagina(ref.url), ref);
      if (lic) found.push(lic); else errores.push(`${ref.url}: no encontré la fecha de la licitación`);
    } catch (e) {
      errores.push(`${ref.url}: ${e?.message || e}`);
    }
  }
  return { items: mergeLicitaciones(prev, found, todayIso), nuevos: found.length, errores, listaOk };
}

// ── Aviso con la página cerrada: un «issue» de GitHub por cada licitación nueva ──

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** «jueves 26 de noviembre de 2026» */
export function fechaLarga(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
}
const fechaCorta = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** «LECAP al 16/02/2027 (nueva)» · «BONCER TZXY7 al 31/05/2027» */
export const textoInstrumento = (i) => `${i.k}${i.sym ? ` ${i.sym}` : ""} al ${fechaCorta(i.due)}${i.sym ? "" : " (nueva)"}`;

/** Título y texto del aviso de una licitación. El título es único por licitación: sirve para no avisar dos veces. */
export function avisoDeLicitacion(lic, { owner, sitio } = {}) {
  const l = sanaLicitacion(lic);
  if (!l) return null;
  const horario = l.from && l.to ? ` Las ofertas se reciben de ${l.from} a ${l.to} (hora de Buenos Aires).` : "";
  const lineas = [
    `El Tesoro licita el **${fechaLarga(l.date)}**.${horario}${l.settle ? ` Liquida el ${fechaLarga(l.settle)}.` : ""}`,
    "",
    ...(l.items.length ? ["Instrumentos:", "", ...l.items.map((i) => `- ${textoInstrumento(i)}`), ""] : []),
    ...(l.url ? [`Llamado oficial: ${l.url}`, ""] : []),
    "Para participar hay que cargar la orden en el banco o el broker, que suelen cerrar antes del horario oficial.",
    ...(sitio ? ["", `Detalle en la página: ${sitio}`] : []),
    ...(owner && /^[A-Za-z0-9-]{1,39}$/.test(owner) ? ["", `cc @${owner}`] : []),
    "",
    "_Aviso automático del flujo «Actualizar y publicar». Para dejar de recibirlos, quitá el paso «Avisar licitaciones nuevas» de `.github/workflows/publicar.yml`._",
  ];
  return { id: l.id, date: l.date, title: `Licitación del Tesoro: ${fechaLarga(l.date)}`, body: lineas.join("\n") };
}

/** Las licitaciones que todavía no pasaron, listas para avisar. */
export function avisosPendientes(items, todayIso, opts) {
  return (items || []).filter((x) => x && isIso(x.date) && x.date >= todayIso).map((x) => avisoDeLicitacion(x, opts)).filter(Boolean);
}
