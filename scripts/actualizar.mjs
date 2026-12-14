// Baja cotizaciones, dividendos, resultados y dólar, y escribe datos/mercado.json.
// Después arma los datos de la página (scripts/armar.mjs).
//
//   npm run actualizar                 -> datos reales (Yahoo Finance, DolarApi, ArgentinaDatos, BYMA)
//   node scripts/actualizar.mjs --muestra carpeta   -> usa respuestas guardadas (para probar sin red)
//
// Si un título falla, se conserva su último dato (con su fecha) y se anota en "errors".
import fs from "node:fs";
import { actualizarLicitaciones } from "./licitaciones.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { armar, FILES, readJson } from "./armar.mjs";
import { quoteFromChart, dividendsFromChart, applyCalendarEvents, indexFromChart, fxFromDolarApi, mepHistory, inflationSeries, bankRates, extendedFromQuote, isoInTz, newsFromSearch, newsKeywords, baQuoteFromChart, isAmbiguousTicker, weekAxis, weeklySeries, mergeDivHist, impliedRatio, bondPanel, bymaPanel, technicals, fundamentalsFromSummary } from "./calculos.mjs";

const DAY = 86400000;
const args = process.argv.slice(2);
const muestraIdx = args.indexOf("--muestra");
const MUESTRA = muestraIdx >= 0 ? path.resolve(args[muestraIdx + 1]) : null;

async function realSources() {
  const { default: YahooFinance } = await import("yahoo-finance2");
  const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
  const getJson = async (url, init = {}) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { "user-agent": "seguimiento-inversiones/3", ...init.headers } });
      if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  };
  // Páginas del sitio oficial donde la Secretaría de Finanzas publica los llamados a licitación.
  const getText = async (url) => {
    if (new URL(url).origin !== "https://www.argentina.gob.ar") throw new Error(`dirección no permitida: ${url}`);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "seguimiento-inversiones/3", accept: "text/html" } });
      if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
      if (new URL(r.url).origin !== "https://www.argentina.gob.ar") throw new Error(`${url} redirige fuera del sitio oficial`);
      const text = await r.text();
      if (text.length > 3_000_000) throw new Error(`página demasiado grande: ${url}`);
      return text;
    } finally {
      clearTimeout(t);
    }
  };
  return {
    pagina: getText,
    chart: (sym, days = 400) => yf.chart(sym, { period1: new Date(Date.now() - days * DAY), interval: "1d", events: "div" }),
    // Un solo pedido por título: fechas de dividendos y resultados, y los datos fundamentales de «Investigación».
    summary: (sym) => yf.quoteSummary(sym, { modules: ["calendarEvents", "summaryDetail", "defaultKeyStatistics", "financialData"] }, { validateResult: false }),
    news: (sym) => yf.search(sym, { quotesCount: 0, newsCount: 20 }),
    quotes: (syms) => yf.quote(syms, {}, { validateResult: false }),
    dolares: () => getJson("https://dolarapi.com/v1/dolares"),
    mepHist: () => getJson("https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa"),
    inflacion: () => getJson("https://api.argentinadatos.com/v1/finanzas/indices/inflacion"),
    plazoFijo: () => getJson("https://api.argentinadatos.com/v1/finanzas/tasas/plazoFijo"),
    // Bonos, letras y ON. Principal: BYMA Open Data, los paneles públicos del propio mercado (unos 20
    // minutos de demora). Una sola consulta por panel y de a una, que BYMA pide no pasar de una por segundo.
    bonosByma: (panel) =>
      getJson(`https://open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free/${panel}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ excludeZeroPxAndQty: false, T0: false, T1: true, T2: false, page_size: 5000 }),
      }),
    // Respaldo: data912 (arg_bonds, arg_notes, arg_corp). Solo se consulta si BYMA falla o viene vacío.
    bonos: (panel) => getJson(`https://data912.com/live/${panel}`),
  };
}

/** Fuente de prueba: lee archivos JSON guardados con el mismo formato que devuelve yahoo-finance2. */
function sampleSources(dir) {
  const file = (name) => path.join(dir, name.replace(/[^A-Za-z0-9._=-]/g, "_") + ".json");
  const load = (name) => {
    const f = file(name);
    if (!fs.existsSync(f)) throw new Error(`sin muestra para ${name}`);
    return JSON.parse(fs.readFileSync(f, "utf8"), (k, v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && ["date", "exDividendDate", "dividendDate", "regularMarketTime"].includes(k) ? new Date(v) : v));
  };
  const cal = (o) => {
    if (!o) return null;
    if (o.earnings?.earningsDate) o.earnings.earningsDate = o.earnings.earningsDate.map((d) => new Date(d));
    return o;
  };
  return {
    chart: async (sym) => load(`chart_${sym}`),
    summary: async (sym) => ({ calendarEvents: cal(load(`cal_${sym}`)), ...(fs.existsSync(file(`fund_${sym}`)) ? load(`fund_${sym}`) : {}) }),
    news: async (sym) => {
      const r = load(`news_${sym}`);
      for (const n of r.news || []) n.providerPublishTime = new Date(n.providerPublishTime);
      return r;
    },
    quotes: async () => (fs.existsSync(file("quotes")) ? load("quotes") : []),
    dolares: async () => load("dolares"),
    mepHist: async () => load("mep_hist"),
    inflacion: async () => load("inflacion"),
    plazoFijo: async () => load("plazo_fijo"),
    pausa: 0,
    bonosByma: async (panel) => (fs.existsSync(file(`byma_${panel}`)) ? load(`byma_${panel}`) : []),
    bonos: async (panel) => (fs.existsSync(file(`bonos_${panel}`)) ? load(`bonos_${panel}`) : []),
    // Páginas guardadas como { "html": "…" } en pagina_<dirección>.json
    pagina: async (url) => load(`pagina_${url.replace(/^https:\/\//, "")}`).html,
  };
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

const NOT_COMPANY = /-USD$|^(SPY|QQQ|DIA|IWM|VTI|VOO|VT|IAU|GLD|SLV|SCHR|SCHP|TIP|TLT|IEF|SHY|SGOV|BND|AGG|LQD|HYG|VNQ|VWO|ARGT|EWZ|USO|XLU|GDX|SMH|ARKK|IBIT|IEMG|IOZ\.AX|VAS\.AX|IVV\.AX|VGS\.AX|ASIA\.AX|HACK\.AX|ARMR\.AX|GOLD\.AX)$/;

export async function actualizar({ src, catalogo, prev, now = new Date(), log = console.log, rapido = false }) {
  const todayBA = isoInTz(now, "America/Buenos_Aires");
  const errors = [];
  const fail = (what, e) => errors.push(`${what}: ${e?.message || e}`);

  // 1) Títulos (NY y ASX). La corrida completa baja 5 años para la historia semanal.
  const days = rapido ? 400 : 1900;
  const weeks = weekAxis(todayBA);
  const series = {};
  const prevHist = prev.hist?.weeks ? prev.hist : null;
  const catalog = {};
  const div = {};
  const earnings = {};
  // Datos fundamentales (P/E, precio objetivo de los analistas…): los trae la corrida completa.
  const fund = {};
  const keepFund = (sym) => { if (prev.fund?.[sym]) fund[sym] = prev.fund[sym]; };
  await pool(catalogo.titulos, 4, async (t) => {
    try {
      const chart = await src.chart(t.yahoo || t.ticker, days);
      const { row, tz, bars } = quoteFromChart(chart, { name: t.nombre, ccy: t.moneda });
      // RSI y medias de 50 y 200 ruedas, para «Investigación». Sin historia suficiente no se guardan.
      for (const [k, v] of Object.entries(technicals(bars))) if (v != null) row[k] = v;
      const before = prev.catalog?.[t.ticker];
      // Nunca retroceder: si Yahoo devuelve una rueda más vieja que la que ya teníamos, queda la que teníamos.
      catalog[t.ticker] = before?.asOf > row.asOf ? { ...before, name: t.nombre } : row;
      delete catalog[t.ticker].ext;
      const old = prevHist?.series?.[t.ticker];
      series[t.ticker] = weeklySeries(weeks, bars, rapido && old ? { weeks: prevHist.weeks, values: old } : null);
      let d = dividendsFromChart(chart, row.asOf, tz);
      if (rapido) d.hist = mergeDivHist(prev.div?.[t.ticker]?.hist, d.hist, new Date(now.getTime() - 1830 * DAY).toISOString().slice(0, 10));
      if (rapido) {
        // Actualización rápida: solo precios. Fechas de dividendos y resultados quedan las de la última completa.
        const oldDiv = prev.div?.[t.ticker];
        if (oldDiv) {
          if (oldDiv.nextEx > todayBA) d.nextEx = oldDiv.nextEx;
          if (oldDiv.nextPay > todayBA) d.nextPay = oldDiv.nextPay;
          d.lastPay = oldDiv.lastPay ?? null;
        }
        if (prev.earnings?.[t.ticker]?.date >= todayBA) earnings[t.ticker] = prev.earnings[t.ticker];
        keepFund(t.ticker);
      } else if (!NOT_COMPANY.test(t.ticker) || d.n12 > 0) {
        try {
          const sum = await src.summary(t.yahoo || t.ticker);
          const r = applyCalendarEvents(d, sum?.calendarEvents ?? null, todayBA);
          d = r.div;
          if (r.earnings && !NOT_COMPANY.test(t.ticker)) earnings[t.ticker] = r.earnings;
          const f = NOT_COMPANY.test(t.ticker) ? null : fundamentalsFromSummary(sum);
          if (f) fund[t.ticker] = f; else if (!NOT_COMPANY.test(t.ticker)) keepFund(t.ticker);
        } catch (e) {
          // quoteSummary es opcional: sin él no hay fechas de pago ni de resultados, y quedan los fundamentales anteriores
          if (prev.earnings?.[t.ticker]?.date >= todayBA) earnings[t.ticker] = prev.earnings[t.ticker];
          keepFund(t.ticker);
        }
      }
      div[t.ticker] = d;
    } catch (e) {
      fail(t.ticker, e);
      if (prev.catalog?.[t.ticker]) catalog[t.ticker] = prev.catalog[t.ticker];
      if (prevHist?.series?.[t.ticker]) series[t.ticker] = weeklySeries(weeks, [], { weeks: prevHist.weeks, values: prevHist.series[t.ticker] });
      if (prev.div?.[t.ticker]) div[t.ticker] = prev.div[t.ticker];
      if (prev.earnings?.[t.ticker]?.date >= todayBA) earnings[t.ticker] = prev.earnings[t.ticker];
      keepFund(t.ticker);
    }
  });

  // 2) BYMA (.BA)
  const ba = {};
  await pool(catalogo.titulos.filter((t) => t.byma), 4, async (t) => {
    try {
      const row = baQuoteFromChart(await src.chart(t.byma.simbolo));
      ba[t.ticker] = { symbol: t.byma.simbolo, name: t.byma.nombre, kind: t.byma.tipo, price: row.price, chg: row.chg, dayChg: row.dayChg, asOf: row.asOf };
    } catch (e) {
      fail(t.byma.simbolo, e);
      if (prev.ba?.[t.ticker]) ba[t.ticker] = prev.ba[t.ticker];
    }
  });

  // 3) Índices, tasa, futuros, AUD/USD
  const indices = [];
  for (const def of catalogo.indices) {
    try {
      indices.push(indexFromChart(await src.chart(def.yahoo), def));
    } catch (e) {
      fail(def.yahoo, e);
      const old = prev.indices?.find((x) => x.id === def.id);
      if (old) indices.push(old);
    }
  }

  // 4) Titulares de Yahoo para los títulos de "investigarSiempre" (y los que se movieron 4 % o más)
  const news = {};
  const bigMovers = Object.entries(catalog).filter(([, r]) => Math.abs(r.chg ?? 0) >= 4).map(([s]) => s);
  const newsFor = Array.from(new Set([...(catalogo.investigarSiempre || catalogo.seguidosPorDefecto || []), ...bigMovers])).filter((s) => catalog[s]);
  if (rapido) Object.assign(news, prev.news || {});
  await pool(rapido ? [] : newsFor, 3, async (sym) => {
    try {
      const def = catalogo.titulos.find((x) => x.ticker === sym) || {};
      const kws = newsKeywords(def);
      const strict = isAmbiguousTicker(sym, def);
      // Para tickers ambiguos se busca por el nombre de la empresa, no por la sigla.
      const items = newsFromSearch(await src.news(strict && kws[0] ? kws[0] : sym), { now, ticker: sym, keywords: kws, strictTicker: strict });
      if (items.length) news[sym] = items;
    } catch (e) {
      // sin titulares nuevos: se conservan los anteriores que todavía sean recientes
      const old = (prev.news?.[sym] || []).filter((n) => n.iso && Date.parse(n.iso) >= now.getTime() - 21 * DAY);
      if (old.length) news[sym] = old;
    }
  });

  // 5) Dólar
  let fx = prev.fx;
  let fxAt = prev.sessions?.fx;
  try {
    const f = fxFromDolarApi(await src.dolares());
    const aud = indices.find((x) => x.id === "audusd");
    fx = { mep: f.mep, ccl: f.ccl, oficial: f.oficial, blue: f.blue, audusd: aud?.level ?? prev.fx?.audusd, audusdChg: aud?.chg ?? prev.fx?.audusdChg };
    fxAt = f.at ? new Date(f.at).toISOString() : now.toISOString();
  } catch (e) {
    fail("DolarApi", e);
  }
  let mepHist = prev.mepHist || [];
  try {
    if (rapido && mepHist.length) {
      mepHist = mepHist.filter(([d]) => d !== todayBA);
      if (fx?.mep?.venta) mepHist.push([todayBA, fx.mep.venta]);
    } else {
      mepHist = mepHistory(await src.mepHist(), catalogo.mepDesde || "2019-01-01", { iso: todayBA, venta: fx?.mep?.venta });
    }
  } catch (e) {
    fail("Historia del MEP", e);
  }

  // Precios fuera de hora de Nueva York (antes de la apertura y después del cierre). Son un dato
  // aparte: el precio y la variación del día siguen saliendo de la rueda regular.
  try {
    const ny = catalogo.titulos.filter((t) => t.moneda !== "AUD" && catalog[t.ticker]);
    const bySymbol = new Map(ny.map((t) => [t.yahoo || t.ticker, t.ticker]));
    const symbols = [...bySymbol.keys()];
    let n = 0;
    for (let i = 0; i < symbols.length; i += 50) {
      const res = await src.quotes(symbols.slice(i, i + 50));
      for (const q of Array.isArray(res) ? res : [res]) {
        const ticker = bySymbol.get(q?.symbol);
        const ext = ticker ? extendedFromQuote(q, catalog[ticker].price) : null;
        if (ext) { catalog[ticker].ext = ext; n++; }
      }
    }
    log(`Fuera de hora: ${n} títulos con precio.`);
  } catch (e) {
    log(`Fuera de hora: sin datos (${e?.message || e}).`);
  }

  // Inflación y tasas de plazo fijo, para la calculadora. Cambian poco: solo en la corrida completa.
  const macro = { inflacion: prev.macro?.inflacion || [], plazoFijo: prev.macro?.plazoFijo || [] };
  if (!rapido) {
    try {
      const inf = inflationSeries(await src.inflacion());
      if (inf.length) macro.inflacion = inf;
    } catch (e) {
      fail("Inflación", e);
    }
    try {
      const pf = bankRates(await src.plazoFijo());
      if (pf.length) macro.plazoFijo = pf;
    } catch (e) {
      fail("Tasas de plazo fijo", e);
    }
  }

  // Bonos, letras y obligaciones negociables de BYMA, para valuar solos los «otros activos» que
  // tengan símbolo. Por cada panel: primero BYMA Open Data; si falla o viene vacío, el respaldo
  // (data912); si también falla, se conservan los precios de la corrida anterior.
  const bondItems = {};
  const bondVia = {};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const BOND_PANELS = [
    { kind: "O", byma: "negociable-obligations", respaldo: "arg_corp" },
    { kind: "L", byma: "lebacs", respaldo: "arg_notes" },
    { kind: "B", byma: "public-bonds", respaldo: "arg_bonds" },
  ];
  for (const [i, p] of BOND_PANELS.entries()) {
    const tryOne = async (fn, parse, panel) => {
      if (!fn) throw new Error("sin fuente");
      const got = parse(await fn(panel), p.kind);
      if (!Object.keys(got).length) throw new Error("panel vacío");
      return got;
    };
    let got = null;
    try {
      if (i && (src.pausa ?? 1200) > 0) await wait(src.pausa ?? 1200);
      got = await tryOne(src.bonosByma, bymaPanel, p.byma);
      bondVia[p.kind] = "byma";
    } catch (e) {
      log(`Bonos (${p.byma}): BYMA sin datos (${e?.cause?.code || e?.cause?.message || e?.message || e}); pruebo el respaldo.`);
      try {
        got = await tryOne(src.bonos, bondPanel, p.respaldo);
        bondVia[p.kind] = "data912";
      } catch (e2) {
        log(`Bonos (${p.respaldo}): respaldo sin datos (${e2?.message || e2}); quedan los precios anteriores.`);
      }
    }
    if (got) Object.assign(bondItems, got);
    else {
      bondVia[p.kind] = "anterior";
      for (const [sym, row] of Object.entries(prev.bonds?.items || {})) if (row?.[2] === p.kind && !bondItems[sym]) bondItems[sym] = row;
    }
  }
  const bondFresh = Object.values(bondVia).some((v) => v !== "anterior");
  const bonds = Object.keys(bondItems).length ? { asOf: bondFresh ? now.toISOString() : prev.bonds?.asOf ?? null, via: bondVia, items: bondItems } : null;
  log(`Bonos, letras y ON: ${Object.keys(bondItems).length} símbolos con precio (ON: ${bondVia.O}, letras: ${bondVia.L}, bonos: ${bondVia.B}).`);

  // Licitaciones del Tesoro: los llamados nuevos se buscan en la corrida completa (dos veces por día
  // y al subir cambios). Si el sitio no responde, quedan las que ya se conocían.
  let tenders = prev.tenders?.items?.length ? prev.tenders : null;
  if (!rapido && src.pagina) {
    const r = await actualizarLicitaciones({ pagina: src.pagina, prev: prev.tenders?.items || [], todayIso: todayBA });
    for (const e of r.errores) log(`Licitaciones: ${e}`);
    tenders = r.items.length || r.listaOk ? { asOf: r.listaOk ? now.toISOString() : prev.tenders?.asOf ?? null, items: r.items } : null;
    log(`Licitaciones: ${r.items.length} en los datos, ${r.nuevos} ${r.nuevos === 1 ? "nueva" : "nuevas"}.`);
  }

  // Control de ratios: si el precio deja de coincidir con el ratio cargado, puede haber cambiado.
  for (const t of catalogo.titulos) {
    const r = t.byma?.ratio;
    const b = ba[t.ticker];
    const imp = impliedRatio(catalog[t.ticker]?.price, fx?.ccl?.venta, b?.price);
    // Solo se compara con precios de la misma rueda: en un feriado argentino Nueva York sigue operando.
    if (r && imp && b.asOf === catalog[t.ticker]?.asOf && Math.abs(imp / r - 1) > 0.15) {
      errors.push(`Aviso: el ratio de ${t.byma.simbolo} (${r}) no coincide con los precios (da ${imp.toFixed(2)}). Revisalo en datos/catalogo.json.`);
    }
  }

  const asOfOf = (sym) => catalog[sym]?.asOf;
  const idxAsOf = (id) => indices.find((x) => x.id === id)?.asOf;
  const baDates = Object.values(ba).map((b) => b.asOf).filter(Boolean).sort();
  const mercado = {
    v: 2,
    generatedAt: now.toISOString(),
    sessions: {
      ny: idxAsOf("spx") || asOfOf("SPY") || prev.sessions?.ny,
      asx: idxAsOf("asx") || prev.sessions?.asx,
      ba: baDates.at(-1) || prev.sessions?.ba,
      fx: fxAt,
    },
    fx,
    mepHist,
    macro,
    catalog,
    ba,
    div,
    earnings,
    fund,
    indices,
    news,
    hist: { weeks, series },
    ...(bonds ? { bonds } : {}),
    ...(tenders ? { tenders } : {}),
    errors,
  };
  const total = catalogo.titulos.length;
  const failed = catalogo.titulos.filter((t) => errors.some((e) => e.startsWith(`${t.ticker}:`))).length;
  log(`Títulos: ${total - failed}/${total} actualizados. Fundamentales: ${Object.keys(fund).length}. BYMA: ${Object.keys(ba).length}. Noticias: ${Object.keys(news).length} títulos. Errores: ${errors.length}.`);
  return { mercado, failed };
}

/**
 * JSON con un renglón por dato (un título, una noticia, una serie) en vez de uno por número:
 * el archivo ocupa la mitad y, al actualizarse, solo cambian los renglones de lo que cambió.
 * Las listas de números y todo lo que ya es corto quedan en una sola línea.
 */
export function compactJson(value, depth = 0) {
  const flat = JSON.stringify(value);
  const isObj = value && typeof value === "object";
  const scalars = Array.isArray(value) && value.every((x) => x === null || typeof x !== "object");
  if (!isObj || scalars || depth >= 3 || (depth > 0 && flat.length <= 4000)) return flat;
  const pad = " ".repeat(depth + 1);
  const items = Array.isArray(value)
    ? value.map((x) => pad + compactJson(x, depth + 1))
    : Object.entries(value).filter(([, x]) => x !== undefined).map(([k, x]) => `${pad}${JSON.stringify(k)}: ${compactJson(x, depth + 1)}`);
  if (items.length === 0) return flat;
  return `${Array.isArray(value) ? "[" : "{"}\n${items.join(",\n")}\n${" ".repeat(depth)}${Array.isArray(value) ? "]" : "}"}`;
}

/**
 * Corre la actualización completa. No corta el proceso: devuelve qué pasó.
 * saved=false si fallaron más de la mitad de los títulos (no se pisa mercado.json).
 */
export async function runActualizar({ muestra = MUESTRA, ahora = null, log = console.log, rapido = args.includes("--rapido") } = {}) {
  const catalogo = readJson(FILES.catalogo);
  const prev = fs.existsSync(FILES.mercado) ? readJson(FILES.mercado) : {};
  const src = muestra ? sampleSources(muestra) : await realSources();
  const now = ahora ? new Date(ahora) : new Date();
  const { mercado, failed } = await actualizar({ src, catalogo, prev, now, log, rapido });
  for (const e of mercado.errors.slice(0, 20)) log(`  error: ${e}`);
  const total = catalogo.titulos.length;
  if (failed > total / 2) {
    log(`Fallaron ${failed} de ${total} títulos: no guardo los precios (¿Yahoo bloqueó el pedido?). Quedan los de la última actualización.`);
    return { saved: false, failed, total, errors: mercado.errors, prevGeneratedAt: prev.generatedAt ?? null };
  }
  fs.writeFileSync(FILES.mercado, compactJson(mercado) + "\n");
  armar({ log });
  return { saved: true, failed, total, errors: mercado.errors, generatedAt: mercado.generatedAt };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const nowArg = args.indexOf("--ahora");
  runActualizar({ ahora: nowArg >= 0 ? args[nowArg + 1] : null })
    .then((r) => { if (!r.saved) process.exit(1); })
    .catch((e) => { console.error(e); process.exit(1); });
}
