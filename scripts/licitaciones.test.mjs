// npm run probar
import test from "node:test";
import assert from "node:assert/strict";
import { htmlText, fechaEs, urlNoticia, llamadosFromLista, tipoInstrumento, instrumentosFromTexto, licitacionFromLlamado, mergeLicitaciones, actualizarLicitaciones, avisoDeLicitacion, avisosPendientes, sanaLicitacion, LISTA_URL } from "./licitaciones.mjs";
import { avisar } from "./avisar.mjs";
import { buildDataset } from "./armar.mjs";

const SLUG = "llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-17";
const URL17 = `https://www.argentina.gob.ar/noticias/${SLUG}`;

// La lista de noticias de Finanzas: cada noticia es un enlace con la fecha y el título adentro.
const LISTA = `<html><body><nav><a href="/economia">Ministerio de Econom&iacute;a</a></nav>
<div class="panels-row">
 <a href="/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados-18" class="panel"><div><time>26 de noviembre de 2026</time><h3>Resultado de la licitación por efectivo de instrumentos del Tesoro Nacional</h3></div></a>
 <a href="/noticias/${SLUG}" class="panel"><div><time>24 de noviembre de 2026</time><h3>Llamado a licitaci&oacute;n de instrumentos del Tesoro Nacional denominados en pesos y en dólares estadounidenses</h3></div></a>
 <a href="/noticias/conversion-de-la-lelink-d30n6-en-el-marco-del-articulo-2deg-del-decreto-84624"><time>13 de noviembre de 2026</time><h3>Conversión de la LELINK D30N6</h3></a>
 <a href="https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-16"><time>05 de noviembre de 2026</time><h3>Llamado a licitación de instrumentos del Tesoro Nacional</h3></a>
 <a href="https://otro-sitio.example/noticias/llamado-a-licitacion-trucho"><h3>Llamado a licitación trucho</h3></a>
 <a href="/noticias/${SLUG}">Llamado a licitación (repetido)</a>
</div></body></html>`;

// La página de un llamado, con las frases del comunicado oficial.
const LLAMADO = `<html><head><meta property="article:published_time" content="2026-11-24T17:33:14-03:00" /><script>var x = "LETRA TRUCHA VENCIMIENTO 1 DE ENERO DE 2030 (ZZZ9)";</script></head><body>
<h1>Llamado a licitación de instrumentos del Tesoro Nacional denominados en pesos y en dólares estadounidenses</h1>
<p>La Secretaría de Finanzas anuncia que procederá a la licitación de los siguientes instrumentos:</p>
<ol type="a">
<li>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 16 DE FEBRERO DE 2027 (nueva);</li>
<li>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 16 DE JULIO DE 2027 (nueva);</li>
<li>BONO DEL TESORO NACIONAL EN PESOS CERO CUP&Oacute;N CON AJUSTE POR CER VENCIMIENTO 31 DE MAYO DE 2027 (TZXY7 - reapertura);</li>
<li>BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER VENCIMIENTO 30 DE JUNIO DE 2028 (TZX28 - reapertura);</li>
<li>LETRA DEL TESORO NACIONAL EN PESOS A TASA TAMAR CON VENCIMIENTO 10 DE MAYO DE 2027 (nueva);</li>
<li>BONO DEL TESORO NACIONAL EN MONEDA DUAL TAMAR / DÓLAR LINKED CON VENCIMIENTO 31 DE ENERO DE 2028 (TMVE8 – reapertura);</li>
<li>LETRA DEL TESORO NACIONAL VINCULADA AL DÓLAR ESTADOUNIDENSE CERO CUPÓN CON VENCIMIENTO 12 DE MARZO DE 2027 (nueva), y</li>
<li>LETRA DEL TESORO NACIONAL VINCULADA AL DÓLAR ESTADOUNIDENSE CERO CUPÓN CON VENCIMIENTO 10 DE MAYO DE 2027 (D10Y7 - reapertura).</li>
</ol>
<p>La recepción de las ofertas para todos los instrumentos comenzará a las 10:00 horas y finalizará a las 15:00 horas del día jueves 26&nbsp;de noviembre de 2026 (T).</p>
<p>La liquidación de todas las ofertas recibidas y adjudicadas se efectuará el día lunes 30 de noviembre de 2026 (T+2).</p>
<p>Para la licitación habrá dos tramos: uno no competitivo y otro competitivo.</p></body></html>`;

test("licitaciones: texto plano y fechas en español", () => {
  assert.equal(htmlText("<p>Hola&nbsp;<b>mundo</b> &amp; c&iacute;a</p><script>alert(1)</script>"), "Hola mundo & cía");
  assert.equal(fechaEs("jueves 26 de noviembre de 2026 (T)"), "2026-11-26");
  assert.equal(fechaEs("1° de SETIEMBRE de 2027"), "2027-09-01");
  assert.equal(fechaEs("31 de febrero de 2027"), null);
  assert.equal(fechaEs("sin fecha"), null);
});

test("licitaciones: solo se aceptan noticias del sitio oficial", () => {
  assert.equal(urlNoticia("/noticias/llamado-licitacion-de-lecap"), "https://www.argentina.gob.ar/noticias/llamado-licitacion-de-lecap");
  assert.equal(urlNoticia("https://www.argentina.gob.ar/noticias/llamado-licitacion-de-lecap"), "https://www.argentina.gob.ar/noticias/llamado-licitacion-de-lecap");
  for (const malo of ["https://otro.example/noticias/llamado-licitacion", "//otro.example/noticias/abc-def", "/noticias/../../etc", "/noticias/abc?x=1", "javascript:alert(1)", "http://www.argentina.gob.ar/noticias/abc-def"]) assert.equal(urlNoticia(malo), null, malo);
});

test("licitaciones: la lista de noticias da los llamados, sin resultados ni repetidos", () => {
  const refs = llamadosFromLista(LISTA);
  assert.deepEqual(refs.map((r) => [r.url.split("-").at(-1), r.pub]), [["17", "2026-11-24"], ["16", "2026-11-05"]]);
  assert.equal(refs[0].title, "Llamado a licitación de instrumentos del Tesoro Nacional denominados en pesos y en dólares estadounidenses");
  assert.deepEqual(llamadosFromLista("<html>bloqueado</html>"), []);
});

test("licitaciones: tipo de instrumento según la descripción oficial", () => {
  const t = (s) => tipoInstrumento(s);
  assert.equal(t("LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS"), "LECAP");
  assert.equal(t("BONO DEL TESORO NACIONAL CAPITALIZABLE EN PESOS"), "BONCAP");
  assert.equal(t("BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER"), "BONCER");
  assert.equal(t("LETRA DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER"), "LECER");
  assert.equal(t("LETRA DEL TESORO NACIONAL EN PESOS A TASA TAMAR"), "LETAMAR");
  assert.equal(t("LETRA DEL TESORO NACIONAL VINCULADA AL DÓLAR ESTADOUNIDENSE CERO CUPÓN"), "LELINK");
  assert.equal(t("BONO DEL TESORO NACIONAL EN MONEDA DUAL TAMAR / DÓLAR LINKED"), "Bono dual");
  assert.equal(t("BONO DE LA NACIÓN ARGENTINA EN DÓLARES ESTADOUNIDENSES 6%"), "BONAR");
});

test("licitaciones: fecha, horario, liquidación e instrumentos del llamado", () => {
  const lic = licitacionFromLlamado(LLAMADO, { url: URL17, title: "Llamado a licitación de instrumentos del Tesoro Nacional", pub: "2026-11-24" });
  assert.equal(lic.id, SLUG);
  assert.deepEqual([lic.date, lic.from, lic.to, lic.settle, lic.pub], ["2026-11-26", "10:00", "15:00", "2026-11-30", "2026-11-24"]);
  assert.deepEqual(lic.items, [
    { k: "LECAP", due: "2027-02-16" },
    { k: "LECAP", due: "2027-07-16" },
    { k: "BONCER", due: "2027-05-31", sym: "TZXY7" },
    { k: "BONCER", due: "2028-06-30", sym: "TZX28" },
    { k: "LETAMAR", due: "2027-05-10" },
    { k: "Bono dual", due: "2028-01-31", sym: "TMVE8" },
    { k: "LELINK", due: "2027-03-12" },
    { k: "LELINK", due: "2027-05-10", sym: "D10Y7" },
  ]);
  // Lo que hay dentro de <script> no se lee
  assert.ok(!lic.items.some((i) => i.sym === "ZZZ9"));
  // Con segunda vuelta (T+1), la liquidación sigue siendo la que dice «liquidación»
  const dos = licitacionFromLlamado(`<p>La recepción de las ofertas comenzará a las 10:00 horas y finalizará a las 15:00 horas del día jueves 12 de marzo de 2026 (T).</p><p>Segunda vuelta para el BONAR 2027: viernes 13 de marzo de 2026 (T+1), de 11:00 a 13:00.</p><p>La liquidación de las ofertas recibidas se efectuará el día lunes 16 de marzo de 2026 (T+2).</p>`, { url: URL17 });
  assert.deepEqual([dos.date, dos.settle], ["2026-03-12", "2026-03-16"]);
  // Sin fecha reconocible (o con una dirección ajena) no hay licitación
  assert.equal(licitacionFromLlamado("<p>Comunicado sin fechas</p>", { url: URL17 }), null);
  assert.equal(licitacionFromLlamado(LLAMADO, { url: "https://otro.example/noticias/llamado-licitacion" }), null);
});

test("licitaciones: la actualización abre solo los llamados nuevos y conserva lo anterior si el sitio falla", async () => {
  const pedidos = [];
  const pagina = async (url) => { pedidos.push(url); if (url === LISTA_URL) return LISTA; if (url === URL17) return LLAMADO; throw new Error("HTTP 404"); };
  const r1 = await actualizarLicitaciones({ pagina, prev: [], todayIso: "2026-11-24", pausaMs: 0 });
  // El llamado 16 (del 5 de noviembre) es reciente pero su página falla: queda anotado y no rompe nada
  assert.deepEqual(pedidos, [LISTA_URL, URL17, URL17.replace(/17$/, "16")]);
  assert.deepEqual([r1.items.length, r1.nuevos, r1.listaOk, r1.errores.length], [1, 1, true, 1]);
  // Segunda corrida: el 17 ya se conoce y no se vuelve a pedir
  pedidos.length = 0;
  const r2 = await actualizarLicitaciones({ pagina, prev: r1.items, todayIso: "2026-11-25", pausaMs: 0 });
  assert.ok(!pedidos.includes(URL17));
  assert.deepEqual(r2.items, r1.items);
  // Sitio caído: se conserva lo que había
  const r3 = await actualizarLicitaciones({ pagina: async () => { throw new Error("HTTP 403"); }, prev: r1.items, todayIso: "2026-11-25", pausaMs: 0 });
  assert.deepEqual([r3.items, r3.listaOk, r3.nuevos], [r1.items, false, 0]);
  // Las de más de 60 días se van solas
  assert.deepEqual(mergeLicitaciones(r1.items, [], "2027-03-01"), []);
});

test("licitaciones: datos saneados y cargados a mano en noticias.json", () => {
  assert.equal(sanaLicitacion({ date: "26/11/2026" }), null);
  const s = sanaLicitacion({ date: "2026-12-11", title: "Hola @alguien <b>", url: "javascript:alert(1)", settle: "2026-12-01", from: "10", items: [{ k: "LECAP", due: "x" }, { k: "LECAP", due: "2027-01-15", sym: "S15E7" }] });
  assert.deepEqual(s, { id: "2026-12-11-Hola alguien b", url: null, title: "Hola alguien b", pub: null, date: "2026-12-11", from: null, to: null, settle: null, items: [{ k: "LECAP", due: "2027-01-15", sym: "S15E7" }] });
  const catalogo = { titulos: [], seguidosPorDefecto: [] };
  const mercado = { catalog: {}, tenders: { asOf: "2026-12-09T21:30:00Z", items: [{ id: "a", url: URL17, title: "Llamado", date: "2026-12-11", items: [] }] } };
  const noticias = { licitaciones: [{ date: "2026-12-18", title: "Licitación de la Provincia", url: "https://ejemplo.gob.ar/llamado", items: [{ k: "Letra", due: "2027-03-18" }] }] };
  const { dataset } = buildDataset(catalogo, mercado, noticias, new Date("2026-12-09T12:00:00Z"));
  assert.deepEqual(dataset.tenders.items.map((x) => [x.date, x.title]), [["2026-12-11", "Llamado"], ["2026-12-18", "Licitación de la Provincia"]]);
  assert.equal(dataset.tenders.asOf, "2026-12-09T21:30:00Z");
  assert.equal(buildDataset(catalogo, { catalog: {} }, {}).dataset.tenders, null);
});

test("licitaciones: un aviso por licitación próxima, sin repetir", async () => {
  const lic = licitacionFromLlamado(LLAMADO, { url: URL17, title: "Llamado a licitación" });
  const a = avisoDeLicitacion(lic, { owner: "usuario", sitio: "https://usuario.github.io/repo/" });
  assert.equal(a.title, "Licitación del Tesoro: jueves 26 de noviembre de 2026");
  assert.match(a.body, /licita el \*\*jueves 26 de noviembre de 2026\*\*\. Las ofertas se reciben de 10:00 a 15:00/);
  assert.match(a.body, /Liquida el lunes 30 de noviembre de 2026\./);
  assert.match(a.body, /- LECAP al 16\/02\/2027 \(nueva\)\n- LECAP al 16\/07\/2027 \(nueva\)\n- BONCER TZXY7 al 31\/05\/2027\n/);
  assert.match(a.body, new RegExp(`Llamado oficial: ${URL17}`));
  assert.match(a.body, /cc @usuario/);
  // Un dueño con caracteres raros no se menciona
  assert.doesNotMatch(avisoDeLicitacion(lic, { owner: "a b\n@c" }).body, /cc @/);
  // Las que ya pasaron no se avisan
  assert.equal(avisosPendientes([lic], "2026-11-26").length, 1);
  assert.equal(avisosPendientes([lic], "2026-11-27").length, 0);

  const llamadas = [];
  const api = (existentes) => async (method, ruta, body) => { llamadas.push([method, ruta, body?.title]); return method === "GET" ? existentes : { number: 1 }; };
  const avisos = avisosPendientes([lic, { ...lic, id: "otra", date: "2026-12-10" }], "2026-11-24");
  assert.deepEqual(await avisar({ api: api([]), avisos, log: () => {} }), ["Licitación del Tesoro: jueves 26 de noviembre de 2026", "Licitación del Tesoro: jueves 10 de diciembre de 2026"]);
  assert.deepEqual(llamadas.map((l) => l[0]), ["GET", "POST", "POST"]);
  // Si el aviso ya existe (aunque esté cerrado), no se crea otro
  llamadas.length = 0;
  assert.deepEqual(await avisar({ api: api([{ title: avisos[0].title }, { title: avisos[1].title }]), avisos, log: () => {} }), []);
  assert.deepEqual(llamadas.map((l) => l[0]), ["GET"]);
  // Sin licitaciones próximas no se consulta nada
  llamadas.length = 0;
  await avisar({ api: api([]), avisos: [], log: () => {} });
  assert.equal(llamadas.length, 0);
});
