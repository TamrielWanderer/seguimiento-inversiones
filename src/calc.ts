// Lógica de la cartera, sin pantalla: ventas (FIFO), resultado realizado, dividendos cobrados
// e historia del valor. Son funciones puras para poder probarlas (scripts/cartera.test.mjs).

export type Ccy = "USD" | "ARS" | "AUD";
/** fx: dólar MEP del día (opcional). fee: comisiones e impuestos, en la moneda de la operación. ced: CEDEAR comprado en dólares. */
export type Lot = { id: string; ticker: string; qty: number; price: number; date: string; ccy: Ccy; fx?: number; fee?: number; ced?: boolean };
export type Sale = { id: string; ticker: string; qty: number; price: number; date: string; ccy: Ccy; fx?: number; fee?: number; ced?: boolean };
/** Activo sin cotización automática (bono, ON, fondo, efectivo...): el valor lo actualiza la persona. */
export type Extra = {
  id: string; name: string; kind: string; ccy: "USD" | "ARS"; cost: number; value: number; date: string; fx?: number;
  /**
   * Opcional, para bonos, letras y ON que cotizan en BYMA: el símbolo, la cantidad de nominales y si
   * el precio es por 1 o por cada 100 nominales. Con esos datos el valor de hoy se calcula solo;
   * `value` queda como respaldo para cuando no hay precio.
   */
  sym?: string; qty?: number; per?: 1 | 100;
};

export const posKey = (x: { ticker: string; ccy: Ccy; ced?: boolean }): string => `${x.ticker}|${x.ccy}${x.ced ? "|D" : ""}`;

/** Tramo de una compra: cuánto, desde cuándo y (si se vendió) hasta cuándo y a qué precio. */
export type Piece = { lot: Lot; qty: number; fee: number; sale: Sale | null; saleFee: number };

export type SalesResult = { pieces: Piece[]; open: Lot[]; unmatched: { sale: Sale; qty: number }[] };

const EPS = 1e-9;

/**
 * Aplica las ventas a las compras por orden de fecha (primero entrado, primero salido).
 * `open` son las compras con la cantidad que queda (la comisión se reparte en proporción).
 */
export function applySales(lots: Lot[], sales: Sale[]): SalesResult {
  const byDate = <T extends { date: string }>(a: T, b: T) => (a.date || "0000").localeCompare(b.date || "0000");
  const left = new Map<string, number>(lots.map((l) => [l.id, l.qty]));
  const pieces: Piece[] = [];
  const unmatched: { sale: Sale; qty: number }[] = [];
  for (const sale of [...sales].sort(byDate)) {
    let need = sale.qty;
    const candidates = lots.filter((l) => posKey(l) === posKey(sale)).sort(byDate);
    for (const lot of candidates) {
      if (need <= EPS) break;
      const have = left.get(lot.id) ?? 0;
      if (have <= EPS) continue;
      const q = Math.min(have, need);
      left.set(lot.id, have - q);
      need -= q;
      pieces.push({ lot, qty: q, fee: ((lot.fee ?? 0) * q) / lot.qty, sale, saleFee: ((sale.fee ?? 0) * q) / sale.qty });
    }
    if (need > EPS) unmatched.push({ sale, qty: need });
  }
  const open: Lot[] = [];
  for (const lot of lots) {
    const q = left.get(lot.id) ?? 0;
    if (q <= EPS) continue;
    pieces.push({ lot, qty: q, fee: ((lot.fee ?? 0) * q) / lot.qty, sale: null, saleFee: 0 });
    open.push(q === lot.qty ? lot : { ...lot, qty: q, fee: lot.fee ? (lot.fee * q) / lot.qty : undefined });
  }
  return { pieces, open, unmatched };
}

/** Cantidad disponible para vender de una posición. */
export function openQty(lots: Lot[], sales: Sale[], key: string): number {
  return applySales(lots, sales).open.filter((l) => posKey(l) === key).reduce((s, l) => s + l.qty, 0);
}

export type Env = {
  /** Dólar MEP (venta) del día pedido o anterior; null si no hay historia para esa fecha. */
  mepOn: (iso: string) => number | null;
  mepToday: number;
  audusd: number;
};

/** Dólar con el que se convierte una operación. */
export function fxOf(x: { date: string; fx?: number }, env: Env): number {
  if (x.fx && x.fx > 0) return x.fx;
  return (x.date ? env.mepOn(x.date) : null) ?? env.mepToday;
}

/** Importe de una operación en USD y en ARS (precio × cantidad ± comisión), con el dólar de su fecha. */
function amounts(native: number, ccy: Ccy, x: { date: string; fx?: number }, env: Env): { usd: number; ars: number } {
  const fx = fxOf(x, env);
  if (ccy === "ARS") return { usd: native / fx, ars: native };
  const usd = ccy === "AUD" ? native * env.audusd : native;
  return { usd, ars: usd * fx };
}

export type Realized = { sale: Sale; qty: number; costUsd: number; proceedsUsd: number; pnlUsd: number; costArs: number; proceedsArs: number; pnlArs: number; costNative: number; proceedsNative: number };

/** Resultado de cada venta (sumando los tramos de compra que consumió). */
export function realizedBySale(pieces: Piece[], env: Env): Realized[] {
  const out = new Map<string, Realized>();
  for (const p of pieces) {
    if (!p.sale) continue;
    const costNative = p.qty * p.lot.price + p.fee;
    const proceedsNative = p.qty * p.sale.price - p.saleFee;
    const c = amounts(costNative, p.lot.ccy, p.lot, env);
    const r = amounts(proceedsNative, p.sale.ccy, p.sale, env);
    const prev = out.get(p.sale.id) ?? { sale: p.sale, qty: 0, costUsd: 0, proceedsUsd: 0, pnlUsd: 0, costArs: 0, proceedsArs: 0, pnlArs: 0, costNative: 0, proceedsNative: 0 };
    prev.qty += p.qty;
    prev.costUsd += c.usd;
    prev.proceedsUsd += r.usd;
    prev.costArs += c.ars;
    prev.proceedsArs += r.ars;
    prev.costNative += costNative;
    prev.proceedsNative += proceedsNative;
    prev.pnlUsd = prev.proceedsUsd - prev.costUsd;
    prev.pnlArs = prev.proceedsArs - prev.costArs;
    out.set(p.sale.id, prev);
  }
  return Array.from(out.values()).sort((a, b) => (b.sale.date || "").localeCompare(a.sale.date || ""));
}

export type DivInfo = {
  /** [fecha ex, monto por acción de Nueva York o de ASX] */
  hist: (ticker: string) => [string, number][];
  /** CEDEARs (o acciones locales) por cada acción de Nueva York; null si no se conoce. */
  ratio: (ticker: string) => number | null;
  /** Moneda en la que paga el título. */
  payCcy: (ticker: string) => "USD" | "AUD";
  /**
   * Para un dividendo con fecha ex ya pasada: undefined si ya se pagó, la fecha de pago si todavía
   * no llegó, o null si falta pagarse y no se conoce la fecha. Si no se pasa, todos cuentan como pagados.
   */
  pendingPay?: (ticker: string, ex: string) => string | null | undefined;
};

/** Dividendo en USD por unidad tenida (acción, CEDEAR o acción local). null si falta el ratio. */
export function divFactor(x: { ticker: string; ccy: Ccy; ced?: boolean }, info: DivInfo, env: Env): number | null {
  const toUsd = info.payCcy(x.ticker) === "AUD" ? env.audusd : 1;
  if (x.ccy === "ARS" || x.ced) {
    const r = info.ratio(x.ticker);
    return r ? toUsd / r : null;
  }
  return toUsd;
}

export type PendingDividend = { ticker: string; ex: string; pay: string | null; usd: number };
/** Un pago ya cobrado: por acción de Nueva York (o de ASX) y en total para tu tenencia, en USD. */
export type PaidDividend = { ticker: string; ex: string; perShare: number; usd: number };
export type Received = {
  /** Lo ya pagado. */
  total: number; byTicker: Record<string, number>; byYear: Record<string, number>; undated: number;
  /** Lo que ya te corresponde (la fecha ex pasó) pero todavía no se pagó. */
  pending: number; pendingItems: PendingDividend[];
  /** El detalle de lo ya pagado, del más nuevo al más viejo. */
  paidItems: PaidDividend[];
};

/**
 * Dividendos que habría cobrado cada tramo según sus fechas: los que tienen fecha ex posterior
 * a la compra y, si se vendió, no posterior a la venta. Bruto, en USD. Las compras sin fecha no cuentan.
 * Los que ya corresponden pero todavía no se pagaron van aparte, en `pending`.
 */
export function receivedDividends(pieces: Piece[], info: DivInfo, env: Env): Received {
  const out: Received = { total: 0, byTicker: {}, byYear: {}, undated: 0, pending: 0, pendingItems: [], paidItems: [] };
  for (const p of pieces) {
    if (!p.lot.date) {
      if (!p.sale) out.undated += 1;
      continue;
    }
    const f = divFactor(p.lot, info, env);
    if (f == null) continue;
    for (const [ex, amt] of info.hist(p.lot.ticker)) {
      if (ex <= p.lot.date) continue;
      if (p.sale && p.sale.date && ex > p.sale.date) continue;
      const usd = p.qty * amt * f;
      const pay = info.pendingPay?.(p.lot.ticker, ex);
      if (pay !== undefined) {
        out.pending += usd;
        const item = out.pendingItems.find((x) => x.ticker === p.lot.ticker && x.ex === ex);
        if (item) item.usd += usd;
        else out.pendingItems.push({ ticker: p.lot.ticker, ex, pay, usd });
        continue;
      }
      out.total += usd;
      const paid = out.paidItems.find((x) => x.ticker === p.lot.ticker && x.ex === ex);
      if (paid) paid.usd += usd;
      else out.paidItems.push({ ticker: p.lot.ticker, ex, perShare: amt, usd });
      out.byTicker[p.lot.ticker] = (out.byTicker[p.lot.ticker] ?? 0) + usd;
      out.byYear[ex.slice(0, 4)] = (out.byYear[ex.slice(0, 4)] ?? 0) + usd;
    }
  }
  out.paidItems.sort((a, b) => b.ex.localeCompare(a.ex) || a.ticker.localeCompare(b.ticker));
  return out;
}

export type HistInput = {
  weeks: string[];
  /** Cierres semanales en la moneda del título (USD o AUD), alineados a weeks. */
  series: (ticker: string) => (number | null)[] | null;
  /** Valor de hoy en USD de una unidad de la posición (acción, CEDEAR...). */
  unitUsdToday: (x: { ticker: string; ccy: Ccy; ced?: boolean }) => number | null;
  /** Ticker de referencia (S&P 500). */
  benchmark: string;
};

export type HistPoint = { week: string; value: number; invested: number; bench: number | null };

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Valor semanal de la cartera en USD desde la primera compra con fecha, junto con lo invertido
 * (neto de ventas) y cuánto valdría lo mismo puesto en el índice de referencia en las mismas fechas.
 * Las posiciones en pesos se siguen con el precio de Nueva York, ancladas a su valor de hoy.
 */
export function portfolioHistory(pieces: Piece[], h: HistInput, env: Env): { points: HistPoint[]; skipped: number } {
  const dated = pieces.filter((p) => p.lot.date);
  const skipped = pieces.filter((p) => !p.lot.date && !p.sale).length;
  if (!dated.length || !h.weeks.length) return { points: [], skipped };
  const first = dated.reduce((m, p) => (p.lot.date < m ? p.lot.date : m), dated[0].lot.date);
  const bench = h.series(h.benchmark);
  const n = h.weeks.length;
  const prep = dated.map((p) => {
    const s = h.series(p.lot.ticker);
    const today = h.unitUsdToday(p.lot);
    const lastClose = s ? s[n - 1] : null;
    const cost = amounts(p.qty * p.lot.price + p.fee, p.lot.ccy, p.lot, env).usd;
    const proceeds = p.sale ? amounts(p.qty * p.sale.price - p.saleFee, p.sale.ccy, p.sale, env).usd : 0;
    return { p, s, scale: s && today != null && lastClose ? today / lastClose : null, cost, proceeds, today };
  });
  const points: HistPoint[] = [];
  let units = 0;
  // Plata que entró antes de que haya precio de la referencia: se convierte cuando aparece.
  let pending = 0;
  const done = new Set<string>();
  for (let i = 0; i < n; i++) {
    const end = addDays(h.weeks[i], 6);
    if (end < first) continue;
    let value = 0;
    let invested = 0;
    const b = bench ? bench[i] : null;
    for (const x of prep) {
      const buyKey = `b${x.p.lot.id}|${x.p.sale?.id ?? ""}`;
      const sellKey = `s${x.p.lot.id}|${x.p.sale?.id ?? ""}`;
      const bought = x.p.lot.date <= end;
      const sold = Boolean(x.p.sale && (x.p.sale.date || "9999") <= end);
      if (bought && !done.has(buyKey)) {
        done.add(buyKey);
        if (b) units += x.cost / b; else pending += x.cost;
      }
      if (sold && !done.has(sellKey)) {
        done.add(sellKey);
        if (b) units -= x.proceeds / b; else pending -= x.proceeds;
      }
      if (bought) invested += x.cost;
      if (sold) invested -= x.proceeds;
      if (bought && !sold) {
        const close = x.s ? x.s[i] : null;
        // Sin serie para esa semana: se usa el costo, para no dibujar un salto falso.
        value += close != null && x.scale != null ? x.p.qty * close * x.scale : x.cost;
      }
    }
    if (b && pending) { units += pending / b; pending = 0; }
    points.push({ week: h.weeks[i], value, invested, bench: b ? units * b : null });
  }
  return { points, skipped };
}

/** Agrupa valores por una etiqueta y devuelve las partes ordenadas, con su porcentaje. */
export function allocation(items: { label: string; value: number }[]): { label: string; value: number; pct: number }[] {
  const total = items.reduce((s, x) => s + Math.max(0, x.value), 0);
  const m = new Map<string, number>();
  for (const x of items) if (x.value > 0) m.set(x.label, (m.get(x.label) ?? 0) + x.value);
  return Array.from(m.entries())
    .map(([label, value]) => ({ label, value, pct: total ? (value / total) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);
}

// ── Plazo fijo y certificado de depósito ────────────────────────────────────

export type DepositInput =
  /** Plazo fijo argentino: tasa nominal anual (TNA), interés simple por los días del plazo. */
  | { kind: "pf"; amount: number; rate: number; days: number; renewals?: number }
  /** Certificado de depósito (CD): rendimiento anual efectivo (APY), interés compuesto. */
  | { kind: "cd"; amount: number; rate: number; months: number };

export type DepositResult = {
  /** Lo que cobrás al final: capital más intereses. */
  final: number;
  interest: number;
  /** Rendimiento de todo el período, en %. */
  periodPct: number;
  /** Tasa efectiva anual, en %. */
  tea: number;
  /** Tasa efectiva cada 30 días, en %. */
  tem: number;
  /** Días totales, contando las renovaciones. */
  days: number;
};

/** rate va en % anual (por ejemplo 32.5). En el plazo fijo, renewals renueva capital más intereses. */
export function depositResult(d: DepositInput): DepositResult | null {
  if (!(d.amount > 0) || !(d.rate >= 0)) return null;
  const r = d.rate / 100;
  if (d.kind === "pf") {
    const n = Math.max(0, Math.floor(d.renewals ?? 0)) + 1;
    if (!(d.days > 0)) return null;
    const per = 1 + (r * d.days) / 365;
    const final = d.amount * per ** n;
    return { final, interest: final - d.amount, periodPct: (per ** n - 1) * 100, tea: (per ** (365 / d.days) - 1) * 100, tem: (per ** (30 / d.days) - 1) * 100, days: d.days * n };
  }
  if (!(d.months > 0)) return null;
  const final = d.amount * (1 + r) ** (d.months / 12);
  return { final, interest: final - d.amount, periodPct: (final / d.amount - 1) * 100, tea: d.rate, tem: ((1 + r) ** (30 / 365) - 1) * 100, days: Math.round((d.months * 365) / 12) };
}

/** Cuánto suben los precios en `days` días con una inflación de `pct` % por período de `per` días. */
export const inflationOver = (pct: number, days: number, per: 30 | 365): number => ((1 + pct / 100) ** (days / per) - 1) * 100;

/** Rendimiento real: lo que queda del rendimiento nominal después de la inflación (todo en %). */
export const realReturn = (nominalPct: number, inflationPct: number): number => ((1 + nominalPct / 100) / (1 + inflationPct / 100) - 1) * 100;

/** Inflación acumulada de los últimos `n` meses de una serie [mes, %]; null si faltan meses. */
export function compoundInflation(series: [string, number][], n = 12): number | null {
  if (series.length < n) return null;
  return (series.slice(-n).reduce((acc, [, v]) => acc * (1 + v / 100), 1) - 1) * 100;
}

/** El mismo depósito medido en la otra moneda: entra a `fxStart` y sale a `fxEnd` (pesos por dólar). */
export function depositInOtherCurrency(amount: number, final: number, ccy: "ARS" | "USD", fxStart: number, fxEnd: number): { start: number; end: number; pct: number } | null {
  if (!(fxStart > 0) || !(fxEnd > 0) || !(amount > 0)) return null;
  const start = ccy === "ARS" ? amount / fxStart : amount * fxStart;
  const end = ccy === "ARS" ? final / fxEnd : final * fxEnd;
  return { start, end, pct: (end / start - 1) * 100 };
}

// ── Rendimiento anualizado (TIR) y resultado contra la inflación ────────────

/** Movimiento de plata: negativo lo que pusiste, positivo lo que recibiste (o lo que vale hoy). */
export type Flow = { date: string; amount: number };

const dayNum = (iso: string): number => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86400000);

/**
 * Tasa interna de retorno anual (en %) de movimientos con fecha: la tasa que, aplicada a cada peso
 * o dólar desde el día en que entró, da lo que hay hoy. A diferencia del resultado total, tiene en
 * cuenta cuándo se hizo cada compra. null si no hay con qué calcularla (falta plata puesta o
 * recibida) o si todo pasó en menos de `minDays` días (anualizar tan poco tiempo no dice nada).
 */
export function xirr(flows: Flow[], minDays = 1): number | null {
  const fs = flows.filter((f) => f.date && Number.isFinite(f.amount) && f.amount !== 0);
  if (!fs.some((f) => f.amount < 0) || !fs.some((f) => f.amount > 0)) return null;
  const t0 = Math.min(...fs.map((f) => dayNum(f.date)));
  const t1 = Math.max(...fs.map((f) => dayNum(f.date)));
  if (t1 - t0 < minDays) return null;
  const xs = fs.map((f) => ({ t: (dayNum(f.date) - t0) / 365, a: f.amount }));
  const npv = (r: number) => xs.reduce((s, x) => s + x.a / (1 + r) ** x.t, 0);
  // Bisección: el valor actual baja al subir la tasa cuando la plata entra antes de salir.
  let lo = -0.9999;
  let hi = 1;
  let flo = npv(lo);
  let fhi = npv(hi);
  while (flo * fhi > 0 && hi < 1e6) { hi *= 4; fhi = npv(hi); }
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200 && hi - lo > 1e-10; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (fm === 0) { lo = hi = mid; break; }
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return ((lo + hi) / 2) * 100;
}

/**
 * Movimientos en USD de cada posición (por posKey): cada compra con su costo en su fecha, cada
 * venta con lo cobrado y, para lo que sigue en cartera, el valor de hoy. Sin dividendos.
 * Una posición con alguna compra sin fecha o sin cotización no entra.
 */
export function positionFlows(pieces: Piece[], env: Env, todayIso: string, unitUsdToday: (x: { ticker: string; ccy: Ccy; ced?: boolean }) => number | null): Map<string, Flow[]> {
  const out = new Map<string, Flow[]>();
  const bad = new Set<string>();
  for (const p of pieces) {
    const key = posKey(p.lot);
    if (!p.lot.date) { bad.add(key); continue; }
    const flows = out.get(key) ?? [];
    flows.push({ date: p.lot.date, amount: -amounts(p.qty * p.lot.price + p.fee, p.lot.ccy, p.lot, env).usd });
    if (p.sale) {
      flows.push({ date: p.sale.date || todayIso, amount: amounts(p.qty * p.sale.price - p.saleFee, p.sale.ccy, p.sale, env).usd });
    } else {
      const u = unitUsdToday(p.lot);
      if (u == null) { bad.add(key); continue; }
      flows.push({ date: todayIso, amount: p.qty * u });
    }
    out.set(key, flows);
  }
  for (const k of bad) out.delete(k);
  return out;
}

/**
 * Cuánto subieron los precios entre dos fechas según la inflación mensual [mes, %] (1,25 = 25 %).
 * Los meses incompletos se prorratean por día. Para los meses que el INDEC todavía no publicó se
 * usa el último dato (`estimated`). null si la serie no llega hasta la fecha de inicio.
 */
export function inflationFactor(series: [string, number][], fromIso: string, toIso: string): { factor: number; estimated: boolean } | null {
  if (!series.length || !fromIso || !toIso) return null;
  if (toIso <= fromIso) return { factor: 1, estimated: false };
  const rates = new Map(series);
  const firstMonth = series[0][0];
  const [lastMonth, lastRate] = series[series.length - 1];
  if (fromIso.slice(0, 7) < firstMonth) return null;
  let factor = 1;
  let estimated = false;
  let y = Number(fromIso.slice(0, 4));
  let m = Number(fromIso.slice(5, 7));
  const endMonth = toIso.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month > endMonth) break;
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    const start = `${month}-01`;
    const dim = dayNum(`${next}-01`) - dayNum(start);
    const a = Math.max(dayNum(fromIso), dayNum(start));
    const b = Math.min(dayNum(toIso), dayNum(`${next}-01`));
    let rate = rates.get(month);
    if (rate == null) {
      if (month < lastMonth) return null;
      rate = lastRate;
      if (b > a) estimated = true;
    }
    if (b > a) factor *= (1 + rate / 100) ** ((b - a) / dim);
    if (m === 12) { y += 1; m = 1; } else m += 1;
  }
  return { factor, estimated };
}

export type RealResult = {
  /** Lo que pusiste, llevado a pesos de hoy con la inflación. */
  adjustedCost: number;
  /** Ganancia o pérdida de poder de compra, en pesos de hoy y en %. */
  pnl: number; pct: number;
  /** Inflación promedio que tuvieron que superar tus compras, ponderada por monto (%). */
  inflationPct: number;
  /** Algún mes usó el último dato publicado porque el INDEC todavía no informó el suyo. */
  estimated: boolean;
};

/**
 * Resultado real en pesos: compara el valor de hoy con lo que costó cada compra ajustado por la
 * inflación desde su fecha. null si alguna compra es anterior al comienzo de la serie.
 */
export function realResultArs(items: { date: string; costArs: number }[], valueArs: number, series: [string, number][], todayIso: string): RealResult | null {
  let cost = 0;
  let adjustedCost = 0;
  let estimated = false;
  for (const it of items) {
    if (!(it.costArs > 0)) continue;
    const f = inflationFactor(series, it.date, todayIso);
    if (!f) return null;
    cost += it.costArs;
    adjustedCost += it.costArs * f.factor;
    estimated = estimated || f.estimated;
  }
  if (!(adjustedCost > 0)) return null;
  return { adjustedCost, pnl: valueArs - adjustedCost, pct: (valueArs / adjustedCost - 1) * 100, inflationPct: (adjustedCost / cost - 1) * 100, estimated };
}

// ── Dividendos realmente cobrados ───────────────────────────────────────────

/** Un cobro cargado a mano (por ejemplo, de un título que la página no sigue). */
export type ManualDividend = { id: string; date: string; label: string; usd: number };
/**
 * Lo que la persona anotó sobre sus dividendos: la retención que se descuenta de los estimados
 * (en %), lo cobrado neto de cada pago (`ticker|fecha ex` → USD; 0 = no lo cobró) y cobros a mano.
 */
export type DividendBook = { tax: number; paid: Record<string, number>; manual: ManualDividend[] };
export type DividendLine = {
  key: string; label: string; date: string;
  /** Monto por acción y estimado bruto; null en los cobros a mano. */
  perShare: number | null; gross: number | null;
  net: number;
  source: "estimado" | "confirmado" | "manual";
};
export type DividendLedger = { lines: DividendLine[]; gross: number; net: number; byYear: Record<string, number>; confirmed: number };

export const dividendKey = (ticker: string, ex: string): string => `${ticker}|${ex}`;

/**
 * Une los pagos estimados con lo anotado: si un pago tiene el neto cobrado, vale ese; si no, el
 * estimado menos la retención. Los cobros a mano se suman. Del más nuevo al más viejo.
 */
export function dividendLedger(paid: PaidDividend[], book: DividendBook): DividendLedger {
  const keep = 1 - Math.min(100, Math.max(0, book.tax || 0)) / 100;
  const lines: DividendLine[] = paid.map((p) => {
    const key = dividendKey(p.ticker, p.ex);
    const own = book.paid[key];
    const confirmed = typeof own === "number" && Number.isFinite(own) && own >= 0;
    return { key, label: p.ticker, date: p.ex, perShare: p.perShare, gross: p.usd, net: confirmed ? own : p.usd * keep, source: confirmed ? "confirmado" : "estimado" };
  });
  for (const m of book.manual) lines.push({ key: `m|${m.id}`, label: m.label, date: m.date, perShare: null, gross: null, net: m.usd, source: "manual" });
  lines.sort((a, b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label));
  const byYear: Record<string, number> = {};
  for (const l of lines) byYear[l.date.slice(0, 4)] = (byYear[l.date.slice(0, 4)] ?? 0) + l.net;
  return {
    lines, byYear,
    gross: lines.reduce((s, l) => s + (l.gross ?? l.net), 0),
    net: lines.reduce((s, l) => s + l.net, 0),
    confirmed: lines.filter((l) => l.source !== "estimado").length,
  };
}

// ── Objetivos de reparto y alertas de precio ────────────────────────────────

export type RebalanceRow = {
  key: string; label: string; value: number;
  /** Peso de hoy y peso objetivo, en % (target es null si no se le puso objetivo). */
  pct: number; target: number | null;
  /** Cuánto comprar (positivo) o vender (negativo) para llegar al objetivo con la plata de hoy. */
  delta: number | null;
  /** Cuánto de la plata nueva conviene poner acá para acercarse al objetivo sin vender nada. */
  buyWithNew: number;
};

/**
 * Compara el reparto de hoy con los objetivos (% por clave). Con `newMoney`, reparte esa plata solo
 * entre lo que quedó por debajo de su objetivo, en proporción a lo que le falta: es la forma de
 * rebalancear sin vender. Lo que sobra (si alcanza para todos) queda en `unassignedNew`.
 */
export function rebalance(items: { key: string; label: string; value: number }[], targets: Record<string, number>, newMoney = 0): { rows: RebalanceRow[]; total: number; targetSum: number; unassignedNew: number } {
  const held = items.filter((x) => x.value > 0);
  const total = held.reduce((s, x) => s + x.value, 0);
  const validTarget = (k: string): number | null => { const t = targets[k]; return typeof t === "number" && t > 0 ? t : null; };
  const base = [
    ...[...held].sort((a, b) => b.value - a.value),
    ...Object.keys(targets).filter((k) => validTarget(k) != null && !held.some((x) => x.key === k)).sort().map((k) => ({ key: k, label: items.find((x) => x.key === k)?.label ?? k, value: 0 })),
  ];
  const extra = Math.max(0, newMoney || 0);
  const gaps = base.map((x) => { const t = validTarget(x.key); return t == null ? 0 : Math.max(0, (t / 100) * (total + extra) - x.value); });
  const gapSum = gaps.reduce((s, g) => s + g, 0);
  const scale = gapSum > extra && gapSum > 0 ? extra / gapSum : 1;
  const rows = base.map((x, i): RebalanceRow => {
    const target = validTarget(x.key);
    return { key: x.key, label: x.label, value: x.value, pct: total ? (x.value / total) * 100 : 0, target, delta: target == null ? null : (target / 100) * total - x.value, buyWithNew: extra > 0 ? gaps[i] * scale : 0 };
  });
  return { rows, total, targetSum: rows.reduce((s, r) => s + (r.target ?? 0), 0), unassignedNew: extra > 0 ? Math.max(0, extra - gapSum) : 0 };
}

/** Aviso de precio: `ba` = precio en pesos en BYMA; si no, el de Nueva York (o ASX). */
export type PriceAlert = { id: string; ticker: string; ba: boolean; op: "gte" | "lte"; price: number };

/** ¿Se cumplió el aviso con el precio de ahora? Sin precio, no. */
export const alertHit = (a: PriceAlert, current: number | null | undefined): boolean =>
  typeof current === "number" && current > 0 && (a.op === "gte" ? current >= a.price : current <= a.price);

// ── Resumen anual (para la declaración de impuestos) ────────────────────────

export type HoldingAt = { key: string; ticker: string; ccy: Ccy; ced: boolean; qty: number; costUsd: number; costArs: number };

/** Lo que había en cartera al cierre de un día: compras hechas hasta ese día y todavía no vendidas, por posición. */
export function holdingsAt(pieces: Piece[], iso: string, env: Env): HoldingAt[] {
  const out = new Map<string, HoldingAt>();
  for (const p of pieces) {
    if (!p.lot.date || p.lot.date > iso) continue;
    if (p.sale && (p.sale.date || "0000") <= iso) continue;
    const key = posKey(p.lot);
    const c = amounts(p.qty * p.lot.price + p.fee, p.lot.ccy, p.lot, env);
    const h = out.get(key) ?? { key, ticker: p.lot.ticker, ccy: p.lot.ccy, ced: Boolean(p.lot.ced), qty: 0, costUsd: 0, costArs: 0 };
    h.qty += p.qty; h.costUsd += c.usd; h.costArs += c.ars;
    out.set(key, h);
  }
  return Array.from(out.values()).sort((a, b) => a.ticker.localeCompare(b.ticker) || a.key.localeCompare(b.key));
}

export type YearSales = { count: number; costUsd: number; proceedsUsd: number; pnlUsd: number; costArs: number; proceedsArs: number; pnlArs: number };

/** Ventas de un año: lo cobrado, lo que había costado y el resultado, en dólares y en pesos de cada fecha. */
export function salesOfYear(realized: Realized[], year: string): { rows: Realized[]; total: YearSales } {
  const rows = realized.filter((r) => (r.sale.date || "").startsWith(year)).sort((a, b) => a.sale.date.localeCompare(b.sale.date));
  const total: YearSales = { count: rows.length, costUsd: 0, proceedsUsd: 0, pnlUsd: 0, costArs: 0, proceedsArs: 0, pnlArs: 0 };
  for (const r of rows) {
    total.costUsd += r.costUsd; total.proceedsUsd += r.proceedsUsd; total.pnlUsd += r.pnlUsd;
    total.costArs += r.costArs; total.proceedsArs += r.proceedsArs; total.pnlArs += r.pnlArs;
  }
  return { rows, total };
}

/** Años con algún movimiento (compra, venta o dividendo), del más nuevo al más viejo, hasta el año en curso. */
export function activeYears(dates: string[], todayIso: string): string[] {
  const ys = dates.filter((d) => /^\d{4}/.test(d)).map((d) => Number(d.slice(0, 4)));
  const last = Number(todayIso.slice(0, 4));
  const first = ys.length ? Math.min(...ys, last) : last;
  return Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
}

// ── Bonos, letras y ON con precio automático ────────────────────────────────

/**
 * ¿El precio es por 1 o por cada 100 nominales? BYMA publica cada 100, pero algunos bancos muestran
 * el precio por unidad: se elige lo que deje el valor más cerca del que ya se conoce. Sin
 * referencia, 100.
 */
export function guessPer(qty: number, price: number, knownValue: number | null): 1 | 100 {
  if (!(qty > 0) || !(price > 0) || knownValue == null || !(knownValue > 0)) return 100;
  const off = (per: number) => Math.abs(Math.log((qty * price) / per / knownValue));
  return off(1) < off(100) ? 1 : 100;
}

/** Valor de hoy de un «otro activo» con símbolo: cantidad × precio ÷ (1 o 100). null si no tiene símbolo o no hay precio. */
export function extraLiveValue(x: Extra, priceOf: (sym: string) => number | null): number | null {
  if (!x.sym || !x.qty || !(x.qty > 0)) return null;
  const px = priceOf(x.sym);
  return px != null && px > 0 ? (x.qty * px) / (x.per ?? 100) : null;
}

// ── Investigación: oportunidades de compra ──────────────────────────────────

/** Datos fundamentales de un título (los baja la actualización completa; ver fundamentalsFromSummary). */
export type Fund = { pe?: number; fpe?: number; pb?: number; tgt?: number; nAn?: number; rec?: number; mcap?: number; beta?: number; rg?: number; eg?: number; pm?: number };

export type ResearchIn = {
  price: number;
  hi52: number;
  lo52: number;
  rsi?: number | null;
  ma50?: number | null;
  ma200?: number | null;
  /** Dividendos de los últimos 12 meses, por acción. */
  divTtm?: number | null;
  /** Cierres semanales (los de `hist`), del más viejo al más nuevo. */
  weekly?: (number | null)[] | null;
  fund?: Fund | null;
  /** Días que faltan para la presentación de resultados. */
  earningsIn?: number | null;
};

/** Señales a favor de mirar un título para comprar. */
export type GoodSignal = "retroceso" | "sobrevendida" | "potencial" | "consenso" | "barata" | "dividendo" | "tendencia";
/** Cosas para tener en cuenta antes de comprar. */
export type Caution = "sobrecomprada" | "bajista" | "enMaximos" | "cara" | "resultados";

export type Research = {
  /** % contra el máximo de 52 semanas (0 o negativo). */
  fromHigh: number;
  /** Dónde está dentro del rango de 52 semanas: 0 = mínimo, 100 = máximo. */
  rangePos: number | null;
  y1: number | null;
  y5: number | null;
  /** % contra el máximo de los últimos 5 años (cierres semanales). */
  fromHigh5: number | null;
  /** % contra la media de 200 ruedas. */
  vsMa200: number | null;
  /** Dividendo de 12 meses sobre el precio, en %. */
  yld: number | null;
  /** % que falta hasta el precio objetivo promedio de los analistas (con 3 o más analistas). */
  upside: number | null;
  good: GoodSignal[];
  caution: Caution[];
};

/** Umbrales de las señales, en un solo lugar para poder explicarlos en la página. */
export const RESEARCH_RULES = { dip: 15, rsiLow: 30, rsiHigh: 70, upside: 15, analysts: 5, buyRec: 2, cheapFpe: 15, dearFpe: 35, yld: 3, nearHigh: 3, earningsDays: 7 } as const;

/**
 * Indicadores y señales de un título para la pantalla «Investigación». Son reglas simples y a la
 * vista (RESEARCH_RULES), no una recomendación: sirven para ordenar la lista y decidir qué mirar.
 */
export function research(x: ResearchIn): Research {
  const R = RESEARCH_RULES;
  const pct = (now: number, ref: number | null | undefined): number | null => (ref != null && ref > 0 && now > 0 ? Math.round((now / ref - 1) * 1000) / 10 : null);
  const w = (x.weekly || []).filter((v): v is number => v != null && v > 0);
  const back = (n: number): number | null => {
    const all = x.weekly || [];
    // n semanas atrás; si ese cierre falta, el anterior más cercano. Sin historia suficiente, null.
    for (let i = all.length - 1 - n; i >= 0 && i >= all.length - 1 - n - 3; i--) if (all[i] != null && (all[i] as number) > 0) return all[i] as number;
    return null;
  };
  const fromHigh = Math.min(0, pct(x.price, x.hi52) ?? 0);
  const span = x.hi52 - x.lo52;
  const rangePos = span > 0 ? Math.max(0, Math.min(100, Math.round(((x.price - x.lo52) / span) * 100))) : null;
  const max5 = w.length >= 60 ? Math.max(...w, x.price) : null;
  const vsMa200 = pct(x.price, x.ma200);
  const yld = x.divTtm && x.divTtm > 0 && x.price > 0 ? Math.round((x.divTtm / x.price) * 1000) / 10 : null;
  const f = x.fund || {};
  const upside = f.tgt && (f.nAn ?? 0) >= 3 ? pct(f.tgt, x.price) : null;
  const up = vsMa200 != null && vsMa200 > 0;
  const good: GoodSignal[] = [];
  const caution: Caution[] = [];
  if (fromHigh <= -R.dip && up) good.push("retroceso");
  if (x.rsi != null && x.rsi < R.rsiLow) good.push("sobrevendida");
  if (upside != null && upside >= R.upside && (f.nAn ?? 0) >= R.analysts) good.push("potencial");
  if (f.rec != null && f.rec <= R.buyRec && (f.nAn ?? 0) >= R.analysts) good.push("consenso");
  if (f.fpe != null && f.fpe < R.cheapFpe) good.push("barata");
  if (yld != null && yld >= R.yld) good.push("dividendo");
  if (up && x.ma50 != null && x.ma200 != null && x.ma50 > x.ma200) good.push("tendencia");
  if (x.rsi != null && x.rsi > R.rsiHigh) caution.push("sobrecomprada");
  if (vsMa200 != null && vsMa200 < 0 && x.ma50 != null && x.ma200 != null && x.ma50 < x.ma200) caution.push("bajista");
  if (fromHigh > -R.nearHigh) caution.push("enMaximos");
  if (f.fpe != null && f.fpe > R.dearFpe) caution.push("cara");
  if (x.earningsIn != null && x.earningsIn >= 0 && x.earningsIn <= R.earningsDays) caution.push("resultados");
  return { fromHigh, rangePos, y1: pct(x.price, back(52)), y5: pct(x.price, back(260)), fromHigh5: max5 ? Math.min(0, pct(x.price, max5) ?? 0) : null, vsMa200, yld, upside, good, caution };
}
