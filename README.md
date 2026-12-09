# Tu Cartera Lite

**Español** · [English](README.en.md)

Una aplicación gratuita para seguir tus inversiones desde Argentina: acciones de Estados Unidos,
CEDEARs, acciones locales y acciones australianas, valuadas en dólares y en pesos con el dólar MEP.

**Abrir la aplicación:** https://tamrielwanderer.github.io/seguimiento-inversiones/

Funciona en el navegador, no pide cuenta, está en español y en inglés, y tiene modo oscuro y
modo claro.

## Qué hace

- **Cartera.** Cargás cada compra con su fecha y te muestra el costo, el valor de hoy y el
  resultado en dólares y en pesos, con el MEP del día de la compra. Admite ventas (se descuentan
  primero las compras más viejas), comisiones, varias carteras y otros activos, como bonos, fondos
  o efectivo. Los bonos, letras y obligaciones negociables con símbolo de BYMA se valúan solos.
- **Rendimiento de verdad.** El rendimiento anual (TIR), que tiene en cuenta cuándo hiciste cada
  compra, y el resultado en pesos comparado con la inflación.
- **Gráfico de rendimiento.** Tu cartera a lo largo del tiempo, comparada con haber puesto la misma
  plata, en las mismas fechas, en el S&P 500.
- **Cómo está repartida.** La cartera por título, sector y país, con un aviso cuando está
  concentrada. Podés fijar un porcentaje objetivo por título y ver cuánto comprar o vender para
  llegar, o cómo repartir plata nueva sin vender.
- **Seguimiento.** Mapa de calor y tabla de precios de los títulos que seguís, con la variación de
  hoy y la de 3 meses, 1 año y 5 años. Con alertas de precio que te avisan al abrir la página.
- **Dividendos.** Lo que ya cobraste (estimado, o el neto que anotes vos), lo que cobrarías en un
  año, el rendimiento sobre tu costo y las próximas fechas ex y de pago, que se pueden pasar a un
  calendario (`.ics`).
- **Resumen anual para impuestos.** Por año: resultado de las ventas, dividendos y tenencia al 31
  de diciembre, con descarga en Excel. Es una ayuda para tu contador, no asesoramiento.
- **Mercado y dólar.** Dólar MEP, CCL, oficial y blue, los índices principales y una tabla de
  CEDEARs con el ratio y el dólar implícito de cada uno.
- **Plazo fijo y CD.** Plazo fijo (con renovaciones opcionales) y certificado de depósito: ponés
  monto, tasa y plazo, y te da los intereses y las tasas efectivas. Después muestra cuánto rinde de
  verdad contra la inflación, el dólar, las tasas de otros bancos y los bonos del Tesoro de EE.UU.
- **Noticias.** Titulares recientes de las empresas de tu lista.
- **Importar y respaldo.** Importá compras desde Excel o CSV, o la tenencia que exporta tu banco
  (probado con Santander). Exportá todo a Excel, descargá un respaldo o pasá la cartera a otro
  dispositivo con un código QR cifrado.
- **En el celular.** Se puede agregar a la pantalla de inicio y abre sin conexión con los últimos
  precios que haya bajado.

## Datos y privacidad

- Los precios se actualizan cada 30 minutos mientras los mercados están abiertos, con unos
  15 minutos de demora. Fuentes: Yahoo Finance, DolarApi, ArgentinaDatos (que republica datos del
  INDEC y del BCRA) y BYMA Open Data (bonos, letras y obligaciones negociables, con unos 20 minutos
  de demora; si BYMA no responde, se usa data912 como respaldo).
- Tu cartera se guarda solo en tu navegador. No hay cuentas, ni servidor, ni cookies.
- Nada de esto es una recomendación de inversión.

## Para desarrolladores

Hecha con React, TypeScript y Vite; se publica con GitHub Pages y se actualiza con GitHub Actions.
La instalación, el circuito de datos y cómo sumar títulos o idiomas están en [`LEEME.md`](LEEME.md).
Para avisar de un problema de seguridad, mirá [`SECURITY.md`](SECURITY.md).

## Licencia

[MIT](LICENSE). Los datos de mercado y las noticias pertenecen a sus fuentes.
