// Cálculos puros (sin red) a partir de las series diarias de Yahoo.
// Todas las variaciones salen de la misma serie de cierres, así que el % de 1 mes
// siempre coincide con el gráfico.

const DAY = 86400000;

/** Fecha ISO (AAAA-MM-DD) de un instante, en la zona horaria del mercado. */
export function isoInTz(date, tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

const round = (n, d = 4) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const pctChange = (now, ref) => (ref ? round((now / ref - 1) * 100, 2) : null);

/** Barras válidas (con cierre) ordenadas por fecha, con la fecha ISO del mercado. */
export function cleanBars(quotes, tz) {
  return (quotes || [])
    .filter((q) => q && q.close != null && Number.isFinite(q.close) && q.date)
    .map((q) => ({ ...q, date: new Date(q.date), iso: isoInTz(new Date(q.date), tz) }))
    .sort((a, b) => a.date - b.date)
    // Yahoo a veces repite la última barra (intradía + cierre): nos quedamos con la última de cada día
    .filter((q, i, arr) => i === arr.length - 1 || arr[i + 1].iso !== q.iso);
}

/**
 * A veces, un rato después del cierre, Yahoo devuelve la serie diaria sin la barra de la última
 * rueda (viene con el cierre vacío), aunque en `meta` sí trae el precio y la hora de esa rueda.
 * En ese caso se agrega la barra desde `meta`, para no retroceder un día y comparar mal.
 */
export function withLatestSession(bars, meta, tz) {
  const price = meta?.regularMarketPrice;
  const at = meta?.regularMarketTime ? new Date(meta.regularMarketTime) : null;
  if (!bars.length || !Number.isFinite(price) || !(price > 0) || !at || Number.isNaN(at.getTime())) return bars;
  const iso = isoInTz(at, tz);
  if (iso <= bars[bars.length - 1].iso) return bars;
  const num = (v) => (Number.isFinite(v) ? v : price);
  return [...bars, { date: at, iso, close: price, open: price, high: num(meta.regularMarketDayHigh), low: num(meta.regularMarketDayLow) }];
}

/** Cierre de la última barra con fecha <= ISO pedida. */
function closeOnOrBefore(bars, iso) {
  let ref = null;
  for (const b of bars) {
    if (b.iso <= iso) ref = b;
    else break;
  }
  return ref ? ref.close : null;
}

function isoMinusDays(iso, days) {
  return new Date(Date.parse(`${iso}T12:00:00Z`) - days * DAY).toISOString().slice(0, 10);
}

/** Puntos semanales de los últimos ~3 meses (último cierre de cada semana + el último dato). */
export function weeklyPoints(bars, lastIso) {
  const from = isoMinusDays(lastIso, 91);
  const recent = bars.filter((b) => b.iso >= from);
  const byWeek = new Map();
  for (const b of recent) {
    const d = new Date(`${b.iso}T12:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
    byWeek.set(monday, b);
  }
  const pts = Array.from(byWeek.values()).map((b) => ({ d: b.iso, v: round(b.close, 4) }));
  return pts;
}

/** Fila de cotización para el catálogo, a partir del resultado de chart(). */
export function quoteFromChart(chart, { name, ccy } = {}) {
  const tz = chart?.meta?.exchangeTimezoneName;
  const bars = withLatestSession(cleanBars(chart?.quotes, tz), chart?.meta, tz);
  if (bars.length < 2) throw new Error("serie sin datos suficientes");
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const price = last.close;
  const dayChg = price - prev.close;
  const yearFrom = isoMinusDays(last.iso, 365);
  const year = bars.filter((b) => b.iso > yearFrom);
  const highs = year.map((b) => b.high ?? b.close).filter(Number.isFinite);
  const lows = year.map((b) => b.low ?? b.close).filter(Number.isFinite);
  const row = {
    name,
    price: round(price),
    chg: pctChange(price, prev.close),
    dayChg: round(dayChg),
    open: round(last.open ?? price),
    high: round(last.high ?? price),
    low: round(last.low ?? price),
    hi52: round(Math.max(...highs, price)),
    lo52: round(Math.min(...lows, price)),
    m1: pctChange(price, closeOnOrBefore(bars, isoMinusDays(last.iso, 30))),
    m3: pctChange(price, closeOnOrBefore(bars, isoMinusDays(last.iso, 91))),
    pts: weeklyPoints(bars, last.iso),
    asOf: last.iso,
  };
  if (ccy === "AUD") row.ccy = "AUD";
  return { row, bars, tz };
}

/** Dividendos: TTM, cantidad de pagos, último y la historia de 24 meses (por fecha ex). */
export function dividendsFromChart(chart, lastIso, tz) {
  const evs = (chart?.events?.dividends || [])
    .filter((e) => e && Number.isFinite(e.amount) && e.date)
    .map((e) => ({ iso: isoInTz(new Date(e.date), tz), amount: e.amount }))
    .sort((a, b) => a.iso.localeCompare(b.iso));
  const from12 = isoMinusDays(lastIso, 365);
  const from24 = isoMinusDays(lastIso, 1830);
  const last12 = evs.filter((e) => e.iso > from12 && e.iso <= lastIso);
  const last = evs.filter((e) => e.iso <= lastIso).at(-1) ?? null;
  return {
    ttm: round(last12.reduce((s, e) => s + e.amount, 0), 4),
    n12: last12.length,
    lastEx: last ? last.iso : null,
    lastAmt: last ? round(last.amount, 6) : null,
    lastPay: null,
    nextEx: null,
    nextPay: null,
    hist: evs.filter((e) => e.iso > from24 && e.iso <= lastIso).map((e) => [e.iso, round(e.amount, 6)]),
  };
}

/** Completa fechas de pago / próximas fechas y resultados con calendarEvents de quoteSummary. */
export function applyCalendarEvents(div, cal, todayIso) {
  const out = { div: div ? { ...div } : null, earnings: null };
  if (!cal) return out;
  const utcIso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
  const ex = utcIso(cal.exDividendDate);
  const pay = utcIso(cal.dividendDate);
  if (out.div) {
    if (ex && ex > todayIso) out.div.nextEx = ex;
    if (pay && pay > todayIso) out.div.nextPay = pay;
    else if (pay && out.div.lastEx && pay >= out.div.lastEx) out.div.lastPay = pay;
  }
  const dates = (cal.earnings?.earningsDate || []).map(utcIso).filter(Boolean).sort();
  const next = dates.find((d) => d >= todayIso);
  if (next) out.earnings = { date: next, estimate: Boolean(cal.earnings?.isEarningsDateEstimate) };
  return out;
}

/** Fila para índices / tasas / futuros / tipos de cambio. */
export function indexFromChart(chart, def) {
  const { row } = quoteFromChart(chart, { name: def.nombre });
  const bars = cleanBars(chart.quotes, chart.meta?.exchangeTimezoneName);
  const prev = bars[bars.length - 2].close;
  const ref1 = closeOnOrBefore(bars, isoMinusDays(row.asOf, 30));
  const ref3 = closeOnOrBefore(bars, isoMinusDays(row.asOf, 91));
  return {
    id: def.id,
    label: def.nombre,
    kind: def.tipo,
    level: row.price,
    chg: row.chg,
    // Para la tasa del Tesoro la variación útil es en puntos básicos
    chgAbs: def.tipo === "tasa" ? round(row.price - prev, 4) : null,
    m1: row.m1,
    m3: row.m3,
    m1Abs: def.tipo === "tasa" && ref1 != null ? round(row.price - ref1, 4) : null,
    m3Abs: def.tipo === "tasa" && ref3 != null ? round(row.price - ref3, 4) : null,
    asOf: row.asOf,
  };
}

/** Dólares de DolarApi (/v1/dolares). */
export function fxFromDolarApi(list) {
  const pick = (casa) => {
    const r = (list || []).find((x) => x.casa === casa);
    return r && Number.isFinite(r.venta) ? { compra: r.compra, venta: r.venta, at: r.fechaActualizacion } : null;
  };
  const mep = pick("bolsa");
  if (!mep) throw new Error("DolarApi no devolvió el MEP (casa bolsa)");
  const ccl = pick("contadoconliqui");
  const strip = (x) => (x ? { compra: x.compra, venta: x.venta } : null);
  return { mep: strip(mep), ccl: strip(ccl), oficial: strip(pick("oficial")), blue: strip(pick("blue")), at: mep.at };
}

/** Historia del MEP (ArgentinaDatos) como [[AAAA-MM-DD, venta], ...] desde la fecha pedida. */
export function mepHistory(rows, desde, today) {
  const byDate = new Map();
  for (const r of rows || []) {
    if (!r || typeof r.fecha !== "string" || !Number.isFinite(r.venta)) continue;
    const d = r.fecha.slice(0, 10);
    if (d >= desde) byDate.set(d, round(r.venta, 2));
  }
  // El dato de hoy de DolarApi es el más reciente: reemplaza al que tenga la historia para hoy.
  if (today && today.venta && today.iso) byDate.set(today.iso, today.venta);
  const all = Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  // Para que la página no pese de más: diario en los últimos 3 años, semanal (último dato de cada semana) antes.
  const ref = today?.iso || all.at(-1)?.[0];
  if (!ref) return all;
  const dailyFrom = `${Number(ref.slice(0, 4)) - 3}${ref.slice(4)}`;
  const weekOf = (iso) => {
    const d = new Date(`${iso}T12:00:00Z`);
    return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
  };
  return all.filter(([d], i) => d >= dailyFrom || i === all.length - 1 || all[i + 1][0] >= dailyFrom || weekOf(all[i + 1][0]) !== weekOf(d));
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Titulares de Yahoo (search) -> [{ title, site, date, href, iso }], los más nuevos primero. */
// Tickers que también son palabras o siglas comunes en inglés (IRS = la agencia de impuestos de EE.UU.).
// Para estos, el ticker suelto en un titular no alcanza: tiene que venir como "(IRS)", "NYSE: IRS" o "$IRS",
// o el titular tiene que nombrar a la empresa.
const AMBIGUOUS = new Set(["IRS", "KO", "T", "V", "C", "MA", "MS", "BA", "DE", "GE", "HD", "PG", "MO", "CAT", "GOLD", "DIS", "NEE", "TS", "TX", "COST", "RIO", "VALE", "TEO", "EDN", "AGRO", "ARCO", "GLOB", "LOMA", "IBM", "VT", "TIP", "AGG", "BND", "USO", "DIA", "SHY"]);
export const isAmbiguousTicker = (t, def = {}) => Boolean(def.noticiasSinTicker) || AMBIGUOUS.has(String(t).replace(/\.[A-Z]+$/, "")) || String(t).replace(/\.[A-Z]+$/, "").length <= 2;

export function newsFromSearch(res, { maxAgeDays = 21, now = new Date(), max = 4, ticker, keywords, strictTicker = false } = {}) {
  const from = now.getTime() - maxAgeDays * DAY;
  const norm = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "'").toLowerCase();
  const base = ticker ? ticker.replace(/\.[A-Z]+$/, "") : "";
  const kws = (keywords || []).map(norm).filter((k) => k.length >= 3);
  const mentions = (title) => {
    if (!ticker && !kws.length) return true;
    const esc = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (base && new RegExp(`(\\(|\\$|(NYSE|NASDAQ|Nasdaq|BYMA|ASX)\\s*:\\s*)${esc}([^A-Za-z]|$)`).test(title)) return true;
    if (base && !strictTicker && new RegExp(`(^|[^A-Za-z])${esc}([^A-Za-z]|$)`).test(title)) return true;
    const t = norm(title);
    return kws.some((k) => t.includes(k));
  };
  return (res?.news || [])
    .filter((n) => n && typeof n.title === "string" && /^https:\/\//.test(n.link || "") && n.providerPublishTime)
    .filter((n) => mentions(n.title))
    .map((n) => ({ t: new Date(n.providerPublishTime), n }))
    .filter(({ t }) => t.getTime() >= from)
    .sort((a, b) => b.t - a.t)
    .slice(0, max)
    .map(({ t, n }) => {
      const iso = isoInTz(t, "America/Buenos_Aires");
      return { title: n.title.trim(), site: n.publisher || "Yahoo Finance", date: `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`, href: n.link, iso };
    });
}

/** Palabras para reconocer titulares de un título: las de noticiasClave o la primera del nombre. */
export function newsKeywords(t) {
  if (Array.isArray(t.noticiasClave) && t.noticiasClave.length) return t.noticiasClave;
  const first = String(t.nombre || "").replace(/\(.*?\)/g, " ").replace(/['’]s\b/g, "").split(/[^\p{L}\p{N}&-]+/u).find((w) => w.length >= 4);
  return first ? [first] : [];
}

/** Cotización BYMA: con la serie si alcanza; si no, con el último precio que informa Yahoo. */
export function baQuoteFromChart(chart) {
  try {
    return quoteFromChart(chart, {}).row;
  } catch (e) {
    const m = chart?.meta || {};
    const price = m.regularMarketPrice;
    if (!Number.isFinite(price)) throw e;
    const prev = Number.isFinite(m.previousClose) ? m.previousClose : null;
    const asOf = m.regularMarketTime ? isoInTz(new Date(m.regularMarketTime), m.exchangeTimezoneName || "America/Argentina/Buenos_Aires") : null;
    return { price, chg: prev ? round((price / prev - 1) * 100, 2) : 0, dayChg: prev ? round(price - prev) : 0, asOf };
  }
}

// ── Historia semanal (5 años) para el gráfico de la cartera ─────────────────
const mondayOf = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
};

/** Lunes de las últimas n semanas, terminando en la semana de lastIso. */
export function weekAxis(lastIso, n = 261) {
  const end = Date.parse(`${mondayOf(lastIso)}T12:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 7 * DAY).toISOString().slice(0, 10));
}

const compact = (v) => (v == null ? null : v >= 100 ? Math.round(v * 100) / 100 : Math.round(v * 10000) / 10000);

/**
 * Último cierre de cada semana, alineado al eje. Lo que las barras no cubren se toma de la
 * serie anterior (las corridas rápidas bajan solo 400 días). Las semanas sin dato repiten la anterior.
 */
export function weeklySeries(weeks, bars, prev) {
  const byWeek = new Map();
  if (prev?.weeks && prev.values) prev.weeks.forEach((w, i) => { if (prev.values[i] != null) byWeek.set(w, prev.values[i]); });
  const firstBarWeek = bars.length ? mondayOf(bars[0].iso) : null;
  for (const b of bars) byWeek.set(mondayOf(b.iso), b.close);
  let last = null;
  return weeks.map((w) => {
    const v = byWeek.get(w);
    if (v != null) last = v;
    else if (firstBarWeek && w < firstBarWeek && !prev) return null;
    return compact(last);
  });
}

/** Une la historia de dividendos anterior con la nueva (por fecha ex). */
export function mergeDivHist(prevHist, hist, fromIso) {
  const m = new Map();
  for (const [d, a] of prevHist || []) if (d > fromIso) m.set(d, a);
  for (const [d, a] of hist || []) m.set(d, a);
  return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
}

/** Ratio que surge de los precios: precio NY × CCL / precio BYMA. */
export function impliedRatio(nyPrice, ccl, baPrice) {
  return nyPrice > 0 && ccl > 0 && baPrice > 0 ? (nyPrice * ccl) / baPrice : null;
}

/**
 * Inflación mensual de ArgentinaDatos ([{ fecha: "2026-10-31", valor: 2.3 }]) como pares
 * ["2026-10", 2.3], del más viejo al más nuevo, solo los últimos `keep` meses.
 */
export function inflationSeries(rows, keep = 120) {
  const byMonth = new Map();
  for (const r of rows || []) {
    if (!r || typeof r.fecha !== "string" || !Number.isFinite(r.valor) || !/^\d{4}-\d{2}/.test(r.fecha)) continue;
    byMonth.set(r.fecha.slice(0, 7), round(r.valor, 2));
  }
  return Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-keep);
}

/**
 * Tasas de plazo fijo por banco de ArgentinaDatos ([{ entidad, tnaClientes, tnaNoClientes }]),
 * como [{ b: banco, tna: % }] de mayor a menor. La fuente las da como fracción (0,2325 = 23,25 %).
 */
export function bankRates(rows) {
  const out = [];
  for (const r of rows || []) {
    const raw = [r?.tnaClientes, r?.tnaNoClientes].filter((x) => Number.isFinite(x) && x > 0);
    if (!r || typeof r.entidad !== "string" || raw.length === 0) continue;
    const best = Math.max(...raw);
    const tna = round(best <= 3 ? best * 100 : best, 2); // ≤ 3 es una fracción; más que eso ya viene en %
    if (tna > 0 && tna < 500) out.push({ b: r.entidad.trim(), tna });
  }
  return out.sort((a, b) => b.tna - a.tna || a.b.localeCompare(b.b));
}

/**
 * Precio fuera de hora (antes de la apertura o después del cierre de Nueva York), a partir de la
 * cotización de Yahoo. Devuelve { s: "pre" | "post", price, chg, at }, con chg en % contra el último
 * cierre regular, o null si el mercado está abierto o no hay operaciones posteriores al cierre.
 */
export function extendedFromQuote(q, lastClose) {
  if (!q || q.marketState === "REGULAR") return null;
  const ms = (d) => (d instanceof Date ? d.getTime() : typeof d === "string" || typeof d === "number" ? new Date(d).getTime() : NaN);
  const base = Number.isFinite(q.regularMarketPrice) && q.regularMarketPrice > 0 ? q.regularMarketPrice : lastClose;
  const reg = ms(q.regularMarketTime);
  if (!Number.isFinite(base) || !(base > 0) || !Number.isFinite(reg)) return null;
  const cands = [
    { s: "pre", price: q.preMarketPrice, at: ms(q.preMarketTime) },
    { s: "post", price: q.postMarketPrice, at: ms(q.postMarketTime) },
  ].filter((c) => Number.isFinite(c.price) && c.price > 0 && Number.isFinite(c.at) && c.at > reg);
  if (cands.length === 0) return null;
  const c = cands.sort((a, b) => b.at - a.at)[0];
  const chg = pctChange(c.price, base);
  if (chg == null || Math.abs(chg) > 60) return null; // un salto así fuera de hora es un dato roto
  return { s: c.s, price: round(c.price), chg, at: new Date(c.at).toISOString() };
}

/**
 * Fuente de respaldo. Un panel de data912 ([{ symbol, c, pct_change, ... }]: bonos, letras u
 * obligaciones negociables de BYMA) como { SÍMBOLO: [último precio, variación del día en %, tipo] }. Solo símbolos con precio.
 * En BYMA estos precios son por cada 100 nominales. `kind`: "B" bono, "L" letra, "O" ON.
 */
export function bondPanel(rows, kind) {
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const sym = typeof r?.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{2,12}$/.test(sym) || typeof r.c !== "number" || !Number.isFinite(r.c) || !(r.c > 0)) continue;
    out[sym] = [round(r.c, 4), typeof r.pct_change === "number" && Number.isFinite(r.pct_change) ? round(r.pct_change, 2) : null, kind];
  }
  return out;
}

/**
 * Fuente principal. Un panel de BYMA Open Data (el mercado mismo, con unos 20 minutos de demora) en el
 * mismo formato que `bondPanel`. La respuesta es una lista o { data: [...] } con filas
 * { symbol, settlementType, trade, closingPrice, previousClosingPrice, ... }.
 * Precio: la última operación del día; si hoy no operó, el cierre, y si no, el cierre anterior.
 * La variación se calcula contra el cierre anterior (sin operación de hoy queda vacía).
 * Si un símbolo viene en más de un plazo, gana la fila con operación y, a igualdad, el plazo más largo.
 */
export function bymaPanel(res, kind) {
  const rows = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
  const pos = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  const best = {};
  for (const r of rows) {
    const sym = typeof r?.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{2,12}$/.test(sym)) continue;
    const trade = pos(r.trade);
    const prevClose = pos(r.previousClosingPrice);
    const price = trade ?? pos(r.closingPrice) ?? prevClose;
    if (price == null) continue;
    const fresh = trade != null || pos(r.closingPrice) != null;
    const rank = (trade != null ? 2 : fresh ? 1 : 0) * 10 + (Number(r.settlementType) || 0);
    if (best[sym] && best[sym].rank >= rank) continue;
    const chg = fresh && prevClose != null ? round((price / prevClose - 1) * 100, 2) : null;
    best[sym] = { rank, row: [round(price, 4), chg != null && Math.abs(chg) <= 60 ? chg : null, kind] };
  }
  return Object.fromEntries(Object.entries(best).map(([sym, b]) => [sym, b.row]));
}

// ── Investigación: indicadores técnicos y datos fundamentales ────────────────

/**
 * Indicadores de la serie diaria: RSI de 14 ruedas (suavizado de Wilder) y medias móviles de 50 y
 * 200 ruedas. Lo que no se puede calcular por falta de historia queda en null.
 */
export function technicals(bars) {
  const closes = (bars || []).map((b) => b.close).filter((c) => Number.isFinite(c) && c > 0);
  const mean = (n) => (closes.length >= n ? round(closes.slice(-n).reduce((s, c) => s + c, 0) / n, 4) : null);
  let rsi = null;
  const N = 14;
  if (closes.length > N * 2) {
    let gain = 0;
    let loss = 0;
    for (let i = 1; i <= N; i++) {
      const d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else loss -= d;
    }
    gain /= N;
    loss /= N;
    for (let i = N + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      gain = (gain * (N - 1) + Math.max(d, 0)) / N;
      loss = (loss * (N - 1) + Math.max(-d, 0)) / N;
    }
    rsi = gain + loss === 0 ? 50 : round(100 * gain / (gain + loss), 1);
  }
  return { rsi, ma50: mean(50), ma200: mean(200) };
}

/**
 * Datos fundamentales de quoteSummary (módulos summaryDetail, defaultKeyStatistics y financialData)
 * en un objeto chico: solo lo que la página muestra, y solo los números que tienen sentido.
 * null si no hay ninguno (por ejemplo, un ETF).
 *   pe / fpe: precio sobre ganancias, de los últimos 12 meses y estimado · pb: precio sobre valor libro
 *   tgt / nAn / rec: precio objetivo promedio de los analistas, cuántos son y su consenso (1 compra fuerte … 5 venta)
 *   mcap: capitalización · beta · rg / eg: crecimiento interanual de ventas y de ganancias (%) · pm: margen neto (%)
 */
export function fundamentalsFromSummary(sum) {
  const sd = sum?.summaryDetail || {};
  const ks = sum?.defaultKeyStatistics || {};
  const fd = sum?.financialData || {};
  const pos = (v, d = 2, max = Infinity) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? round(v, d) : undefined);
  const pct = (v) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 50 ? round(v * 100, 1) : undefined);
  const out = {
    pe: pos(sd.trailingPE, 1, 2000),
    fpe: pos(sd.forwardPE ?? ks.forwardPE, 1, 2000),
    pb: pos(ks.priceToBook, 2, 2000),
    tgt: pos(fd.targetMeanPrice, 2),
    nAn: pos(fd.numberOfAnalystOpinions, 0, 500),
    rec: pos(fd.recommendationMean, 2, 5),
    mcap: pos(sd.marketCap, 0),
    beta: typeof sd.beta === "number" && Number.isFinite(sd.beta) && Math.abs(sd.beta) < 10 ? round(sd.beta, 2) : typeof ks.beta === "number" && Number.isFinite(ks.beta) && Math.abs(ks.beta) < 10 ? round(ks.beta, 2) : undefined,
    rg: pct(fd.revenueGrowth),
    eg: pct(fd.earningsGrowth),
    pm: pct(fd.profitMargins ?? ks.profitMargins),
  };
  if (!out.tgt || !out.nAn) { delete out.tgt; delete out.nAn; delete out.rec; }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : null;
}
