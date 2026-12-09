// npm run probar  (Node 22.18+ importa TypeScript directamente)
import test from "node:test";
import assert from "node:assert/strict";
import { applySales, realizedBySale, receivedDividends, portfolioHistory, allocation, openQty, divFactor } from "../src/calc.ts";

const env = { mepOn: (iso) => ({ "2025-01-10": 1000, "2025-06-10": 1200, "2026-01-10": 1500 })[iso] ?? null, mepToday: 1600, audusd: 0.65 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test("ventas: primero entrado, primero salido, con comisión repartida", () => {
  const lots = [
    { id: "b", ticker: "KO", qty: 10, price: 60, date: "2025-06-10", ccy: "USD", fee: 5 },
    { id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD", fee: 10 },
    { id: "c", ticker: "KO", qty: 4, price: 100, date: "2025-01-10", ccy: "ARS" },
  ];
  const sales = [{ id: "s1", ticker: "KO", qty: 15, price: 70, date: "2026-01-10", ccy: "USD", fee: 3 }];
  const r = applySales(lots, sales);
  assert.deepEqual(r.open.map((l) => [l.id, l.qty, l.fee]), [["b", 5, 2.5], ["c", 4, undefined]]);
  assert.equal(r.unmatched.length, 0);
  const [x] = realizedBySale(r.pieces, env);
  // costo: 10×50+10 + 5×60+2,5 = 812,5 ; cobrado: 15×70−3 = 1047
  near(x.costUsd, 812.5);
  near(x.proceedsUsd, 1047);
  near(x.pnlUsd, 234.5);
  // en pesos: costo al dólar de cada compra, venta al dólar de la venta
  near(x.costArs, 510 * 1000 + 302.5 * 1200);
  near(x.proceedsArs, 1047 * 1500);
  assert.equal(openQty(lots, sales, "KO|USD"), 5);
  assert.equal(openQty(lots, sales, "KO|ARS"), 4);
});

test("vender más de lo que hay queda marcado", () => {
  const r = applySales([{ id: "a", ticker: "KO", qty: 2, price: 1, date: "", ccy: "USD" }], [{ id: "s", ticker: "KO", qty: 5, price: 1, date: "2026-01-10", ccy: "USD" }]);
  assert.equal(r.open.length, 0);
  assert.equal(r.unmatched[0].qty, 3);
});

test("resultado realizado de un lote en pesos descuenta la devaluación", () => {
  const lots = [{ id: "a", ticker: "GGAL", qty: 100, price: 1000, date: "2025-01-10", ccy: "ARS" }];
  const sales = [{ id: "s", ticker: "GGAL", qty: 100, price: 1500, date: "2026-01-10", ccy: "ARS" }];
  const [x] = realizedBySale(applySales(lots, sales).pieces, env);
  near(x.pnlArs, 50000); // +50 % en pesos
  near(x.costUsd, 100);
  near(x.proceedsUsd, 100); // 0 % en dólares: el dólar también subió 50 %
  near(x.pnlUsd, 0);
});

const info = {
  hist: (t) => (t === "KO" ? [["2025-03-01", 0.5], ["2025-09-01", 0.5], ["2026-03-01", 0.6]] : []),
  ratio: (t) => (t === "KO" ? 5 : null),
  payCcy: () => "USD",
};

test("dividendos cobrados según las fechas de compra y de venta", () => {
  const lots = [
    { id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD" },
    { id: "b", ticker: "KO", qty: 50, price: 100, date: "2025-06-10", ccy: "ARS" }, // CEDEAR 5:1
    { id: "c", ticker: "KO", qty: 99, price: 1, date: "", ccy: "USD" },
    { id: "d", ticker: "XX", qty: 10, price: 1, date: "2025-01-10", ccy: "ARS" }, // sin ratio
  ];
  const sales = [{ id: "s", ticker: "KO", qty: 10, price: 70, date: "2026-01-10", ccy: "USD" }];
  // sale consume el lote sin fecha primero (se considera el más viejo): quedan a (10) y 89 de c
  const r = receivedDividends(applySales(lots, sales).pieces, info, env);
  // a: 10 × (0,5+0,5+0,6) = 16 ; b: 50 × (0,5+0,6)/5 = 11
  near(r.total, 27);
  near(r.byYear["2025"], 10 + 5);
  near(r.byYear["2026"], 6 + 6);
  assert.equal(r.undated, 1);
  assert.equal(divFactor({ ticker: "XX", ccy: "ARS" }, info, env), null);
  near(divFactor({ ticker: "KO", ccy: "USD", ced: true }, info, env), 0.2);
});

test("historia: valor, invertido y referencia con las mismas fechas", () => {
  const weeks = ["2025-01-06", "2025-01-13", "2025-01-20", "2025-01-27"];
  const data = { KO: [50, 55, 60, 66], SPY: [100, 100, 110, 121], GGAL: [10, 10, 20, 20] };
  const h = { weeks, series: (t) => data[t] ?? null, unitUsdToday: (x) => (x.ccy === "ARS" ? 2 : data[x.ticker].at(-1)), benchmark: "SPY" };
  const lots = [
    { id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD" },
    { id: "b", ticker: "GGAL", qty: 100, price: 1000, date: "2025-01-10", ccy: "ARS" }, // 100 USD al MEP 1000
    { id: "c", ticker: "KO", qty: 1, price: 1, date: "", ccy: "USD" },
  ];
  const sales = [{ id: "s", ticker: "KO", qty: 4, price: 60, date: "2025-01-22", ccy: "USD" }];
  // el lote sin fecha se vende primero (1), después 3 del lote a
  const { points, skipped } = portfolioHistory(applySales(lots, sales).pieces, h, env);
  assert.equal(points.length, 4);
  assert.equal(skipped, 0);
  // semana 1: KO 10×50 + GGAL 100 × 10 × (2/20) = 500 + 100
  near(points[0].value, 600);
  near(points[0].invested, 600);
  near(points[0].bench, 600);
  // semana 3 (después de vender 3 KO a 60): KO 7×60 + GGAL 100×20×0,1 = 420 + 200
  near(points[2].value, 620);
  near(points[2].invested, 600 - 180);
  // referencia: 6 unidades de SPY, menos 180/110
  near(points[2].bench, (6 - 180 / 110) * 110);
  // última semana = valor de hoy
  near(points[3].value, 7 * 66 + 100 * 2);
});

test("reparto por etiqueta", () => {
  const a = allocation([{ label: "Tec", value: 60 }, { label: "Fin", value: 30 }, { label: "Tec", value: 10 }, { label: "Nada", value: 0 }]);
  assert.deepEqual(a.map((x) => [x.label, x.value, x.pct]), [["Tec", 70, 70], ["Fin", 30, 30]]);
});

test("historia: compras anteriores a los datos de la referencia entran cuando hay precio", () => {
  const weeks = ["2025-01-06", "2025-01-13", "2025-01-20"];
  const data = { KO: [50, 55, 60], SPY: [null, 100, 110] };
  const h = { weeks, series: (t) => data[t] ?? null, unitUsdToday: (x) => data[x.ticker].at(-1), benchmark: "SPY" };
  const { points } = portfolioHistory(applySales([{ id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD" }], []).pieces, h, env);
  assert.equal(points[0].bench, null);
  near(points[1].bench, 500);
  near(points[2].bench, 550);
});

test("idiomas: todos los textos tienen traducción al inglés", async () => {
  const { collectKeys } = await import("./textos.mjs");
  const fs = await import("node:fs");
  const en = JSON.parse(fs.readFileSync(new URL("../src/lang/en.json", import.meta.url), "utf8"));
  const missing = collectKeys().filter((k) => !(k in en));
  assert.deepEqual(missing, []);
  // Las variables {0}, {1}... tienen que estar en la traducción
  for (const [k, v] of Object.entries(en)) {
    const a = (k.match(/\{\d+\}/g) || []).sort().join();
    const b = (v.match(/\{\d+\}/g) || []).sort().join();
    assert.equal(b, a, `variables distintas en: ${k}`);
  }
});

test("calendario .ics: eventos de día completo, texto escapado y líneas de hasta 75 bytes", async () => {
  const { buildIcs } = await import("../src/ics.ts");
  const ics = buildIcs([
    { date: "2026-12-31", title: "KO: pago de dividendo", detail: "Fecha ex 30/11; estimado, antes de impuestos. " + "ñ".repeat(60), uid: "KO-pay-2026-12-31@x" },
  ], "Dividendos", new Date("2026-11-21T12:00:00Z"));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101"));
  assert.ok(ics.includes("DTSTAMP:20261121T120000Z"));
  assert.ok(ics.replace(/\r\n /g, "").includes(String.raw`Fecha ex 30/11\; estimado\, antes`));
  for (const l of ics.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
});

test("QR cifrado: ida y vuelta, y con otro código no se puede abrir", async () => {
  const { packSync, unpackSync, newSyncKey, findSync, normalizeKey } = await import("../src/sync.ts");
  const data = { v: 1, w: ["KO", "MSFT"], l: Array.from({ length: 40 }, (_, i) => ({ id: "l" + i, ticker: "KO", qty: i + 1, price: 60.5, date: "2026-01-15", ccy: "USD" })) };
  const key = newSyncKey();
  assert.match(key, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const packed = await packSync(data, key);
  assert.ok(packed.length < 900, "comprime: " + packed.length);
  assert.ok(!packed.includes("ticker") && !packed.includes(btoa("ticker").slice(0, 6)));
  assert.deepEqual(await unpackSync(packed, key.toLowerCase().replace("-", " ")), data);
  await assert.rejects(unpackSync(packed, "AAAA-AAAA"));
  assert.equal(findSync("https://x.github.io/app/#s=" + packed), packed);
  assert.equal(findSync("hola"), null);
  assert.equal(normalizeKey(" ab-cd 23 "), "ABCD23");
});

test("plazo fijo y CD: intereses, tasas efectivas y renovaciones", async () => {
  const { depositResult } = await import("../src/calc.ts");
  const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);
  // $ 1.000.000 al 36,5 % TNA por 30 días: 1.000.000 × 0,365 × 30/365 = 30.000
  const pf = depositResult({ kind: "pf", amount: 1_000_000, rate: 36.5, days: 30 });
  near(pf.interest, 30_000); near(pf.final, 1_030_000); near(pf.tem, 3); near(pf.tea, (1.03 ** (365 / 30) - 1) * 100, 1e-6);
  // Renovando dos veces capital e intereses: 1,03³
  const pf3 = depositResult({ kind: "pf", amount: 1_000_000, rate: 36.5, days: 30, renewals: 2 });
  near(pf3.final, 1_092_727); assert.equal(pf3.days, 90);
  // CD: USD 10.000 al 4,5 % APY por 18 meses
  const cd = depositResult({ kind: "cd", amount: 10_000, rate: 4.5, months: 18 });
  near(cd.final, 10_000 * 1.045 ** 1.5); assert.equal(cd.tea, 4.5);
  near(depositResult({ kind: "cd", amount: 10_000, rate: 4.5, months: 12 }).interest, 450);
  assert.equal(depositResult({ kind: "pf", amount: 0, rate: 30, days: 30 }), null);
  assert.equal(depositResult({ kind: "pf", amount: 100, rate: 30, days: 0 }), null);
  near(depositResult({ kind: "pf", amount: 100, rate: 0, days: 30 }).interest, 0);
});

test("plazo fijo contra inflación y dólar", async () => {
  const { inflationOver, realReturn, compoundInflation, depositInOtherCurrency } = await import("../src/calc.ts");
  const near = (a, b, tol = 0.005) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);
  near(inflationOver(2.5, 30, 30), 2.5); near(inflationOver(2.5, 60, 30), 5.0625); near(inflationOver(3, 365, 365), 3);
  near(realReturn(3, 2.5), (1.03 / 1.025 - 1) * 100); near(realReturn(3, 3), 0); assert.ok(realReturn(2, 3) < 0);
  near(compoundInflation(Array.from({ length: 12 }, (_, i) => ["m" + i, 2]), 12), (1.02 ** 12 - 1) * 100);
  assert.equal(compoundInflation([["a", 2]], 12), null);
  // $ 1.000.000 → $ 1.030.000; el MEP pasa de 1.000 a 1.050: de USD 1.000 a USD 980,95
  const usd = depositInOtherCurrency(1_000_000, 1_030_000, "ARS", 1000, 1050);
  near(usd.start, 1000); near(usd.end, 980.952, 0.001); near(usd.pct, -1.905, 0.001);
  // Si el MEP sube exactamente lo mismo que el interés, queda igual en dólares
  near(depositInOtherCurrency(1_000_000, 1_030_000, "ARS", 1000, 1030).pct, 0);
  const ars = depositInOtherCurrency(10_000, 10_450, "USD", 1000, 1200);
  near(ars.start, 10_000_000); near(ars.end, 12_540_000); near(ars.pct, 25.4);
});

test("inflación y tasas de plazo fijo de ArgentinaDatos", async () => {
  const { inflationSeries, bankRates } = await import("./calculos.mjs");
  assert.deepEqual(inflationSeries([{ fecha: "2026-10-31", valor: 2.4 }, { fecha: "2026-09-30", valor: 2.2 }, { fecha: "mal", valor: 1 }, { fecha: "2026-08-31", valor: null }]), [["2026-09", 2.2], ["2026-10", 2.4]]);
  assert.equal(inflationSeries(Array.from({ length: 130 }, (_, i) => ({ fecha: `20${10 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-28`, valor: 1 }))).length, 120);
  assert.deepEqual(bankRates([{ entidad: " Banco A ", tnaClientes: 0.265, tnaNoClientes: null }, { entidad: "Banco B", tnaClientes: null, tnaNoClientes: 0.31 }, { entidad: "Banco C", tnaClientes: 28.5 }, { entidad: "Sin tasa" }, null]),
    [{ b: "Banco B", tna: 31 }, { b: "Banco C", tna: 28.5 }, { b: "Banco A", tna: 26.5 }]);
});

test("dividendos: lo que pasó la fecha ex pero todavía no se pagó va aparte", () => {
  const info = {
    hist: () => [["2026-09-01", 1.86], ["2026-12-01", 1.93]],
    ratio: () => 24, payCcy: () => "USD",
    pendingPay: (_t, ex) => (ex === "2026-12-01" ? "2026-12-15" : undefined),
  };
  const env = { mepOn: () => 1500, mepToday: 1600, audusd: 0.65 };
  const lots = [
    { id: "a", ticker: "MCD", qty: 260, price: 19200, date: "2026-11-12", ccy: "ARS" },
    { id: "b", ticker: "MCD", qty: 240, price: 15000, date: "2026-08-01", ccy: "ARS" },
  ];
  const r = receivedDividends(applySales(lots, []).pieces, info, env);
  near(r.total, (240 * 1.86) / 24);            // solo el de septiembre, del lote viejo
  near(r.pending, (500 * 1.93) / 24);          // el de diciembre, de los dos lotes
  assert.equal(r.pendingItems.length, 1);
  assert.deepEqual({ ...r.pendingItems[0], usd: 0 }, { ticker: "MCD", ex: "2026-12-01", pay: "2026-12-15", usd: 0 });
  assert.equal(r.byYear["2026"], r.total);
  assert.deepEqual(r.paidItems.map((x) => [x.ticker, x.ex, x.perShare]), [["MCD", "2026-09-01", 1.86]]);
  near(r.paidItems[0].usd, r.total);
});

test("tenencia del banco: acciones y CEDEARs como compras, bonos y desconocidos como otros activos", async () => {
  const { interpretHoldings, parseArNumber } = await import("../src/tenencia.ts");
  near(parseArNumber("$ 9.225,00"), 9225);
  near(parseArNumber("-$ 7.725,00"), -7725);
  near(parseArNumber("+$ 58.080,00"), 58080);
  near(parseArNumber("1.210"), 1210);
  near(parseArNumber("5.000.000"), 5000000);
  near(parseArNumber("$ 1,008"), 1.008);
  near(parseArNumber(12.5), 12.5);
  assert.equal(parseArNumber("Sin información"), null);
  // Mismo formato que exporta Santander («Tenencia de Activos»), con números inventados.
  const rows = [
    ["Categoría", "Símbolo", "Descripción", "Cantidad", "Último Precio", "Monto Actual", "Resultado", "Moneda", "Disponible"],
    ["Acciones", "YPFD", "YPF S.A.", "100", "$ 5.000,00", "$ 500.000,00", "+$ 50.000,00", "ARS", "Sí"],
    ["Acciones", "CRES", "CRESUD S.A.", "1.200", "$ 1.500,00", "$ 1.800.000,00", "Sin información", "ARS", "Sí"],
    ["Cedears", "MCD", "MC DONALDS CORP. (CEDEAR)", "20", "$ 20.000,00", "$ 400.000,00", "-$ 40.000,00", "ARS", "Sí"],
    ["Cedears", "MCDD", "MC DONALDS CORP. (CEDEAR)", "10", "U$S 14,00", "U$S 140,00", "+U$S 20,00", "USD", "Sí"],
    ["Bonos", "S16F7", "LECAP TESORO NACIONAL VTO. 16/02/2027", "2.000.000", "$ 1,008", "$ 2.015.100,00", "Sin información", "ARS", "Sí"],
    ["Acciones", "MOLA", "MOLINOS AGRO S.A.", "10", "$ 17.000,00", "$ 170.000,00", "+$ 20.000,00", "ARS", "Sí"],
    ["Acciones", "XXXX", "FILA ROTA", "cero", "$ 1,00", "$ 1,00", "", "ARS", "Sí"],
    ["", "", "", "", "", "", "", "", ""],
  ];
  const h = interpretHoldings(rows, { YPFD: "YPF", CRES: "CRESY", MCD: "MCD" });
  assert.deepEqual(h.positions.map((p) => [p.ticker, p.ccy, p.ced, p.qty, p.costKnown]), [
    ["YPF", "ARS", false, 100, true], ["CRESY", "ARS", false, 1200, false], ["MCD", "ARS", false, 20, true], ["MCD", "USD", true, 10, true],
  ]);
  near(h.positions[0].price, 4500);    // (500.000 − 50.000) / 100
  near(h.positions[1].price, 1500);    // sin resultado: el precio de hoy
  near(h.positions[2].price, 22000);   // (400.000 + 40.000) / 20
  near(h.positions[3].price, 12);
  assert.deepEqual(h.others.map((o) => [o.name, o.kind, o.ccy, o.cost, o.value, o.costKnown]), [
    ["S16F7 · LECAP TESORO NACIONAL VTO. 16/02/2027", "Bono", "ARS", 2015100, 2015100, false],
    ["MOLA · MOLINOS AGRO S.A.", "Otro", "ARS", 150000, 170000, true],
  ]);
  assert.deepEqual(h.errors.map((e) => e.row), [8]);
  // Una lista de compras (la plantilla) no es una tenencia
  assert.equal(interpretHoldings([["Acción", "Mercado/Moneda", "Cantidad", "Precio de compra", "Fecha de compra"], ["PBR", "USD", "10", "17,30", "16/11/2026"]], {}), null);
});

test("TIR: tiene en cuenta cuándo entró cada compra", async () => {
  const { xirr, positionFlows } = await import("../src/calc.ts");
  // 100 que en un año son 110: 10 % anual
  near(xirr([{ date: "2025-01-01", amount: -100 }, { date: "2026-01-01", amount: 110 }]), 10, 1e-4);
  // 100 que en dos años son 121: también 10 % anual, aunque el resultado total sea 21 %
  near(xirr([{ date: "2024-01-01", amount: -100 }, { date: "2026-01-01", amount: 121 }]), 10, 0.05);
  // Dos aportes: el segundo estuvo la mitad del tiempo
  const r = xirr([{ date: "2025-01-01", amount: -100 }, { date: "2025-07-02", amount: -100 }, { date: "2026-01-01", amount: 215 }]);
  assert.ok(r > 9.9 && r < 10.3, String(r));
  near(xirr([{ date: "2025-01-01", amount: -100 }, { date: "2026-01-01", amount: 50 }]), -50, 1e-4);
  assert.equal(xirr([{ date: "2025-01-01", amount: -100 }]), null);
  assert.equal(xirr([{ date: "2025-01-01", amount: -100 }, { date: "2025-01-20", amount: 105 }], 90), null);
  // Movimientos por posición: compra, venta parcial y lo que queda valuado a hoy
  const lots = [{ id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD" }, { id: "b", ticker: "GGAL", qty: 100, price: 1000, date: "2025-01-10", ccy: "ARS" }, { id: "c", ticker: "SINF", qty: 1, price: 1, date: "", ccy: "USD" }];
  const sales = [{ id: "s", ticker: "KO", qty: 4, price: 60, date: "2025-06-10", ccy: "USD" }];
  const flows = positionFlows(applySales(lots, sales).pieces, env, "2026-01-10", (x) => (x.ticker === "KO" ? 70 : x.ticker === "GGAL" ? 2 : 1));
  assert.deepEqual(flows.get("KO|USD").map((f) => [f.date, f.amount]).sort(), [["2025-01-10", -200], ["2025-01-10", -300], ["2025-06-10", 240], ["2026-01-10", 420]].sort());
  assert.deepEqual(flows.get("GGAL|ARS").map((f) => [f.date, f.amount]), [["2025-01-10", -100], ["2026-01-10", 200]]);
  assert.equal(flows.has("SINF|USD"), false);
});

test("resultado real en pesos: el costo se ajusta por la inflación desde cada compra", async () => {
  const { inflationFactor, realResultArs } = await import("../src/calc.ts");
  const serie = [["2026-01", 10], ["2026-02", 10], ["2026-03", 10]];
  near(inflationFactor(serie, "2026-01-01", "2026-03-01").factor, 1.21);
  near(inflationFactor(serie, "2026-01-01", "2026-01-16").factor, 1.1 ** (15 / 31));
  near(inflationFactor(serie, "2026-03-10", "2026-03-10").factor, 1);
  // Abril todavía no se publicó: se usa el último dato y se avisa
  const abril = inflationFactor(serie, "2026-03-01", "2026-05-01");
  near(abril.factor, 1.21);
  assert.equal(abril.estimated, true);
  assert.equal(inflationFactor(serie, "2025-12-31", "2026-03-01"), null);
  // 1000 puestos el 1/1 con 21 % de inflación: hacen falta 1210 para empatar
  const real = realResultArs([{ date: "2026-01-01", costArs: 1000 }], 1331, serie, "2026-03-01");
  near(real.adjustedCost, 1210);
  near(real.pct, 10);
  near(real.inflationPct, 21);
  assert.equal(realResultArs([{ date: "2020-01-01", costArs: 1000 }], 1331, serie, "2026-03-01"), null);
});

test("dividendos cobrados: lo anotado reemplaza al estimado y la retención se descuenta del resto", async () => {
  const { dividendLedger, dividendKey } = await import("../src/calc.ts");
  const paid = [{ ticker: "KO", ex: "2026-03-10", perShare: 0.5, usd: 100 }, { ticker: "MCD", ex: "2026-06-01", perShare: 1.9, usd: 50 }, { ticker: "PBR", ex: "2025-12-01", perShare: 0.3, usd: 20 }];
  const sinNada = dividendLedger(paid, { tax: 0, paid: {}, manual: [] });
  near(sinNada.net, 170);
  assert.equal(sinNada.confirmed, 0);
  const book = { tax: 30, paid: { [dividendKey("KO", "2026-03-10")]: 65.5, [dividendKey("PBR", "2025-12-01")]: 0 }, manual: [{ id: "x", date: "2026-07-15", label: "MOLA", usd: 12 }] };
  const l = dividendLedger(paid, book);
  assert.deepEqual(l.lines.map((x) => [x.label, x.source]), [["MOLA", "manual"], ["MCD", "estimado"], ["KO", "confirmado"], ["PBR", "confirmado"]]);
  near(l.net, 12 + 35 + 65.5 + 0);
  near(l.gross, 12 + 50 + 100 + 20);
  near(l.byYear["2026"], 112.5);
  near(l.byYear["2025"], 0);
  assert.equal(l.confirmed, 3);
});

test("objetivos de reparto: cuánto falta, y cómo repartir plata nueva sin vender", async () => {
  const { rebalance, alertHit } = await import("../src/calc.ts");
  const items = [{ key: "A", label: "A", value: 600 }, { key: "B", label: "B", value: 300 }, { key: "C", label: "C", value: 100 }];
  const r = rebalance(items, { A: 50, B: 30, D: 20 });
  assert.deepEqual(r.rows.map((x) => x.key), ["A", "B", "C", "D"]);
  near(r.total, 1000);
  near(r.targetSum, 100);
  near(r.rows[0].delta, -100);          // A: sobra
  near(r.rows[1].delta, 0);
  assert.equal(r.rows[2].delta, null);  // C: sin objetivo
  near(r.rows[3].delta, 200);           // D: falta todo
  near(r.rows[3].pct, 0);
  // 100 de plata nueva: solo D y B están por debajo de su objetivo sobre 1100 (220 y 30)
  const n = rebalance(items, { A: 50, B: 30, D: 20 }, 100);
  near(n.rows[0].buyWithNew, 0);
  near(n.rows[1].buyWithNew, (100 * 30) / 250);
  near(n.rows[3].buyWithNew, (100 * 220) / 250);
  near(n.rows.reduce((s, x) => s + x.buyWithNew, 0), 100);
  near(n.unassignedNew, 0);
  // Si la plata alcanza para todos los faltantes, sobra
  const m = rebalance([{ key: "A", label: "A", value: 100 }], { A: 50 }, 100);
  near(m.rows[0].buyWithNew, 0);
  near(m.unassignedNew, 100);
  assert.equal(alertHit({ id: "1", ticker: "KO", ba: false, op: "gte", price: 70 }, 70), true);
  assert.equal(alertHit({ id: "1", ticker: "KO", ba: false, op: "gte", price: 70 }, 69.9), false);
  assert.equal(alertHit({ id: "1", ticker: "KO", ba: true, op: "lte", price: 30000 }, 29000), true);
  assert.equal(alertHit({ id: "1", ticker: "KO", ba: true, op: "lte", price: 30000 }, null), false);
});

test("resumen anual: tenencia a una fecha, ventas del año y años con movimientos", async () => {
  const { holdingsAt, salesOfYear, activeYears } = await import("../src/calc.ts");
  const lots = [
    { id: "a", ticker: "KO", qty: 10, price: 50, date: "2025-01-10", ccy: "USD" },
    { id: "b", ticker: "GGAL", qty: 100, price: 1000, date: "2025-06-10", ccy: "ARS" },
    { id: "c", ticker: "KO", qty: 5, price: 60, date: "2026-01-10", ccy: "USD" },
  ];
  const sales = [{ id: "s", ticker: "KO", qty: 4, price: 70, date: "2025-06-10", ccy: "USD" }];
  const sr = applySales(lots, sales);
  // Al 31/12/2025: 6 KO (10 − 4 vendidas) y 100 GGAL; la compra de 2026 todavía no existe
  const h25 = holdingsAt(sr.pieces, "2025-12-31", env);
  assert.deepEqual(h25.map((x) => [x.ticker, x.qty]), [["GGAL", 100], ["KO", 6]]);
  near(h25[1].costUsd, 300);
  near(h25[0].costUsd, 100000 / 1200);
  near(h25[0].costArs, 100000);
  // Antes de la venta, las 10 KO
  assert.deepEqual(holdingsAt(sr.pieces, "2025-03-01", env).map((x) => [x.ticker, x.qty]), [["KO", 10]]);
  assert.deepEqual(holdingsAt(sr.pieces, "2026-12-31", env).map((x) => [x.ticker, x.qty]), [["GGAL", 100], ["KO", 11]]);
  const realized = realizedBySale(sr.pieces, env);
  const y25 = salesOfYear(realized, "2025");
  assert.equal(y25.total.count, 1);
  near(y25.total.costUsd, 200);
  near(y25.total.proceedsUsd, 280);
  near(y25.total.pnlUsd, 80);
  near(y25.total.pnlArs, 280 * 1200 - 200 * 1000);
  assert.equal(salesOfYear(realized, "2026").total.count, 0);
  assert.deepEqual(activeYears(["2024-05-01", "2026-01-10", ""], "2026-12-09"), ["2026", "2025", "2024"]);
  assert.deepEqual(activeYears([], "2026-12-09"), ["2026"]);
});

test("bonos con precio automático: valor por cantidad y precio cada 1 o cada 100 nominales", async () => {
  const { guessPer, extraLiveValue } = await import("../src/calc.ts");
  // El banco muestra una letra a 1,008 por nominal; BYMA la publica a 100,755 cada 100
  assert.equal(guessPer(5000000, 100.755, 5037750), 100);
  assert.equal(guessPer(5000000, 1.00755, 5037750), 1);
  assert.equal(guessPer(1000, 87150, null), 100);
  const base = { id: "x", name: "Letra", kind: "Bono", ccy: "ARS", cost: 5000000, value: 5000000, date: "2026-12-09" };
  const priceOf = (s) => (s === "S16F7" ? 100.755 : null);
  near(extraLiveValue({ ...base, sym: "S16F7", qty: 5000000, per: 100 }, priceOf), 5037750);
  near(extraLiveValue({ ...base, sym: "S16F7", qty: 1000, per: 1 }, priceOf), 100755);
  assert.equal(extraLiveValue({ ...base, sym: "NOEXISTE", qty: 10, per: 100 }, priceOf), null);
  assert.equal(extraLiveValue(base, priceOf), null);
});

test("investigación: indicadores y señales de compra", async () => {
  const { research } = await import("../src/calc.ts");
  // 5 años de cierres semanales: sube de 50 a 180 y hoy está en 150
  const weekly = Array.from({ length: 261 }, (_, i) => 50 + i * 0.5);
  const r = research({ price: 150, hi52: 190, lo52: 110, rsi: 28, ma50: 160, ma200: 140, divTtm: 6, weekly, fund: { fpe: 12, tgt: 190, nAn: 12, rec: 1.8 } });
  near(r.fromHigh, -21.1);
  assert.equal(r.rangePos, 50);
  near(r.y1, (150 / weekly[208] - 1) * 100, 0.06);
  near(r.y5, 200);
  near(r.fromHigh5, (150 / 180 - 1) * 100, 0.06);
  near(r.vsMa200, 7.1);
  near(r.yld, 4);
  near(r.upside, 26.7);
  assert.deepEqual(r.good, ["retroceso", "sobrevendida", "potencial", "consenso", "barata", "dividendo", "tendencia"]);
  assert.deepEqual(r.caution, []);
  // Cerca del máximo, cara, sobrecomprada y con resultados en días
  const hot = research({ price: 99, hi52: 100, lo52: 50, rsi: 78, ma50: 90, ma200: 80, fund: { fpe: 60, tgt: 120, nAn: 2 }, earningsIn: 3 });
  assert.deepEqual(hot.caution, ["sobrecomprada", "enMaximos", "cara", "resultados"]);
  assert.deepEqual(hot.good, ["tendencia"]);
  assert.equal(hot.upside, null);                 // con menos de 3 analistas no se muestra el objetivo
  // En baja: lejos del máximo pero debajo de la media de 200 no cuenta como «retroceso»
  const weak = research({ price: 60, hi52: 100, lo52: 55, rsi: 45, ma50: 65, ma200: 80 });
  assert.deepEqual(weak.good, []);
  assert.deepEqual(weak.caution, ["bajista"]);
  // Sin datos nuevos (antes de la primera actualización) no hay señales ni se rompe nada
  const bare = research({ price: 10, hi52: 10, lo52: 10 });
  assert.deepEqual([bare.rangePos, bare.y1, bare.y5, bare.vsMa200, bare.yld, bare.upside, bare.good], [null, null, null, null, null, null, []]);
});
