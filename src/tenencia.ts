// Lee la «tenencia de activos» que exportan los bancos y brokers argentinos (probado con el Excel
// de Santander): una foto de lo que se tiene hoy, no una lista de compras. Columnas típicas:
// Categoría, Símbolo, Descripción, Cantidad, Último Precio, Monto Actual, Resultado, Moneda.
// Son funciones puras para poder probarlas (scripts/cartera.test.mjs).

export type HoldingPosition = {
  row: number;
  /** Ticker del catálogo (el de Nueva York), por ejemplo YPF para YPFD. */
  ticker: string;
  /** Símbolo como figura en el archivo (BYMA). */
  symbol: string;
  ccy: "ARS" | "USD";
  /** CEDEAR o acción local comprada en dólares (especie D). */
  ced: boolean;
  qty: number;
  /** Costo por unidad, en la moneda de la fila. Si el archivo no trae el resultado, es el último precio. */
  price: number;
  costKnown: boolean;
};

export type HoldingOther = {
  row: number;
  /** Símbolo y cantidad como figuran en el archivo: sirven para buscarle precio si es un bono, una letra o una ON. */
  symbol: string;
  qty: number;
  name: string;
  kind: string;
  ccy: "ARS" | "USD";
  cost: number;
  value: number;
  costKnown: boolean;
};

export type HoldingError = { row: number; text: string; error: string };

export type HoldingsParse = { positions: HoldingPosition[]; others: HoldingOther[]; errors: HoldingError[] };

type Col = "symbol" | "name" | "category" | "qty" | "last" | "value" | "result" | "ccy";

const HEADERS: Record<Col, string[]> = {
  symbol: ["simbolo", "especie", "ticker", "codigo"],
  name: ["descripcion", "nombre", "denominacion", "detalle"],
  category: ["categoria", "tipo", "tipo de activo", "instrumento"],
  qty: ["cantidad", "cantidad nominal", "nominales", "tenencia"],
  last: ["ultimo precio", "precio actual", "precio", "cotizacion", "ultima cotizacion"],
  value: ["monto actual", "valor actual", "valuacion", "monto", "importe", "tenencia valorizada"],
  result: ["resultado", "ganancia perdida", "resultado total", "rendimiento"],
  ccy: ["moneda"],
};

function norm(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Número escrito a la argentina: "$ 9.225,00", "-$ 7.725,00", "+$ 58.080,00", "1.210", "$ 1,008". */
export function parseArNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let t = String(raw ?? "").replace(/\s/g, "").replace(/U\$S|US\$|USD|ARS|\$/gi, "");
  if (!t || !/\d/.test(t)) return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  t = t.replace(/[()+-]/g, "");
  if (!/^[\d.,]+$/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** Busca la fila de encabezados de una tenencia. Devuelve null si el archivo no tiene ese formato. */
export function findHoldingsHeader(rows: unknown[][]): { row: number; map: Partial<Record<Col, number>> } | null {
  const maxScan = Math.min(rows.length, 20);
  for (let r = 0; r < maxScan; r++) {
    const map: Partial<Record<Col, number>> = {};
    (rows[r] || []).forEach((cell, c) => {
      const h = norm(cell);
      if (!h) return;
      for (const k of Object.keys(HEADERS) as Col[]) {
        if (map[k] == null && HEADERS[k].includes(h)) { map[k] = c; return; }
      }
    });
    // Lo que la distingue de una lista de compras: símbolo y cantidad, con el monto de hoy y sin «precio de compra».
    if (map.symbol != null && map.qty != null && map.value != null && (map.last != null || map.result != null)) return { row: r, map };
  }
  return null;
}

function kindOf(category: string, name: string): string {
  const c = norm(category);
  const n = norm(name);
  if (/\bon\b|obligacion/.test(c) || /obligacion negociable|\bon\b/.test(n)) return "Obligación negociable";
  if (/bono|letra|titulo|publico|lecap|boncap|renta fija/.test(c) || /\b(bono|lecap|boncap|letra|bonar|global|tesoro)\b/.test(n)) return "Bono";
  if (/fondo|fci/.test(c)) return "Fondo común";
  if (/plazo fijo/.test(c)) return "Plazo fijo";
  if (/efectivo|saldo|caja|cuenta/.test(c)) return "Efectivo";
  return "Otro";
}

/**
 * Interpreta la tenencia. `bySymbol` traduce el símbolo de BYMA (sin .BA) al ticker del catálogo.
 * Las acciones y CEDEARs conocidos salen como posiciones; lo demás (bonos, letras, títulos que la
 * página no sigue) como «otros activos», con lo que costaron y lo que valen hoy.
 * Devuelve null si las filas no tienen el formato de una tenencia.
 */
export function interpretHoldings(rows: unknown[][], bySymbol: Record<string, string>): HoldingsParse | null {
  const header = findHoldingsHeader(rows);
  if (!header) return null;
  const { map } = header;
  const cell = (row: unknown[], k: Col): unknown => (map[k] != null ? row[map[k] as number] : "");
  const str = (v: unknown): string => String(v ?? "").trim();
  const out: HoldingsParse = { positions: [], others: [], errors: [] };
  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const symbol = str(cell(row, "symbol")).toUpperCase().replace(/\s+/g, "").replace(/\.BA$/, "");
    const name = str(cell(row, "name"));
    const rawQty = str(cell(row, "qty"));
    // Filas vacías, subtotales y totales: sin símbolo o sin cantidad.
    if (!symbol && !rawQty) continue;
    if (!symbol || /^total/i.test(symbol) || /^total/i.test(str(cell(row, "category")))) continue;
    const excelRow = r + 1;
    const text = [symbol, name, rawQty].filter(Boolean).join(" · ");
    const qty = parseArNumber(rawQty);
    if (qty == null || !(qty > 0)) { out.errors.push({ row: excelRow, text, error: "La cantidad tiene que ser un número mayor a cero." }); continue; }
    const last = parseArNumber(cell(row, "last"));
    const valueCell = parseArNumber(cell(row, "value"));
    const value = valueCell != null && valueCell > 0 ? valueCell : last != null && last > 0 ? last * qty : null;
    if (value == null) { out.errors.push({ row: excelRow, text, error: "Falta el monto actual o el último precio." }); continue; }
    const result = parseArNumber(cell(row, "result"));
    const costKnown = result != null && value - result > 0;
    const cost = costKnown ? value - (result as number) : value;
    const ccy: "ARS" | "USD" = /usd|u s|dolar|dollar/.test(norm(cell(row, "ccy"))) ? "USD" : "ARS";
    const category = str(cell(row, "category"));
    const equity = !category || /accion|cedear|equity|renta variable/.test(norm(category));
    // En dólares las especies suelen terminar en D (o C, por cable): MCDD es MCD en dólares.
    const ticker = equity ? bySymbol[symbol] ?? (ccy === "USD" && /[DC]$/.test(symbol) ? bySymbol[symbol.slice(0, -1)] : undefined) : undefined;
    if (ticker) {
      out.positions.push({ row: excelRow, ticker, symbol, ccy, ced: ccy === "USD", qty, price: cost / qty, costKnown });
    } else {
      out.others.push({ row: excelRow, symbol, qty, name: name ? `${symbol} · ${name}` : symbol, kind: kindOf(category, name), ccy, cost, value, costKnown });
    }
  }
  return out;
}
