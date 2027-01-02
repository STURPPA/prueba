# FlyWithFer · Navegación VFR

App web instalable (PWA) de navegación para aviación general, pensada para el teléfono o la tablet en cabina.

## Qué hace (MVP)

- **Mapa** MapLibre con satélite (por defecto, con nombres de lugares), oscuro, calles o topográfico; norte arriba o track arriba; centrar en el avión y zoom.
- **Vista 3D tipo Google Earth**: relieve real (Terrain Tiles de AWS) con inclinación y sombreado; se activa o desactiva con el botón 3D.
- **Ruta en 3D a su altitud**: con el 3D activo, la ruta se dibuja como una cinta elevada con una cortina hasta el suelo y un poste en cada punto. Asciende desde el aeródromo de salida (~400 ft/NM) hasta la altitud de crucero del plan, y en la STAR y la aproximación baja a la altitud publicada de cada punto («7000 FT+», «IAF · 4000 FT+», «FL130+»…) hasta la elevación del destino. Colores por fase: verde SID, magenta en ruta, ámbar STAR, rojo aproximación. Cada punto muestra «▲ altitud prevista». Lógica en `src/lib/route-profile.ts` y dibujo en `src/components/route-3d.ts`.
- **Instrumentos**: GS, altitud (estimada de altímetro, con la del GPS debajo), TRK, BRG y distancia/ETE al destino, y estado del GPS.
- **Direct-To** a cualquier aeródromo (buscador por OACI, nombre o ciudad) o a un punto tocado en el mapa.
- **Cercanos**: los 20 aeródromos más próximos con distancia y rumbo, y D→ con un toque.
- **Ruta**: añade aeródromos o puntos del mapa, reordena, navega la ruta con secuenciado automático: un punto queda volado (✓ y en gris) al pasar a 1 nm, al dejarlo al través o al virar antes hacia el siguiente. En vuelo, una ruta nueva parte de «Mi posición», y «Navegar ruta» entra por el tramo donde va el avión. Cambiar la aerovía, la llegada o una escala en vuelo no corta el seguimiento (`src/lib/route-follow.ts`, pruebas con `npm test`).
- **Altitud estimada de altímetro**: el GPS da la altura real y el altímetro mide presión, por lo que en verano a 14.000 ft difieren varios cientos de pies. Con el pronóstico de altura de cada nivel de presión (Open-Meteo) se estima lo que marca el altímetro, con QNH hasta la altitud de transición y 1013 más arriba. Se baja solo con señal y sirve unas 12 h sin conexión; sin pronóstico se muestra «ALT GPS». No reemplaza al altímetro. El planeo y la grabación siguen con la altitud del GPS (`src/lib/altimetry.ts`, `src/components/altimeter.tsx`).
- **GPS del iPhone en un iPad sin GPS** (solo con la app instalada en los dos): en Ajustes, el iPhone queda en «Enviar» y el iPad en «Recibir». La posición va por Bluetooth, una vez por segundo, así que no usa internet y el iPad puede seguir en el Wi‑Fi compartido del iPhone. El iPhone envía también con la pantalla bloqueada. Mientras recibe, el iPad no mezcla su propia ubicación: si se corta, la barra lo dice. Código: `ios/App/App/PhoneLink.swift` (enlace), `PhoneLinkPacket.swift` (mensaje, probado con `ios/PacketTest`) y `src/lib/phone-link.ts`.
- **Grabación de vuelo**: traza GPS guardada en el dispositivo, bitácora y exportación GPX.
- **Repetir un vuelo grabado**: en Bitácora, «Repetir vuelo» vuelve a pasar el vuelo sobre el mapa con el avión moviéndose por la traza (el vuelo completo punteado y lo recorrido en verde), con play/pausa, velocidad 1× a 60×, barra para avanzar o retroceder, y hora, altitud y GS de cada momento. Las pausas de más de 1 minuto se saltan. Funciona sin conexión; mientras dura, la posición sale del vuelo y no del GPS (`src/lib/replay.ts`, `src/components/replay-bar.tsx`).
- **Planificar en el computador**: en pantallas grandes el mapa tiene un panel lateral para armar la ruta, con rumbo, distancia y tiempo de cada tramo a la TAS planificada.
- **Enviar la ruta al celular** con un enlace o código QR; al abrirlo, el teléfono pregunta si guardar la ruta (queda disponible sin conexión).
- **Capas de Google Earth (KML/KMZ)**: incluye «Aeródromos de Chile» (radioayudas, puntos visuales, zonas peligrosas, restringidas y prohibidas, parapentes/láser/globos, volcanes, CTR, ATZ y aeródromos), con cada carpeta activable en Capas. Manda el AIP Chile Vol. I y II; del KMZ de la DGAC solo queda lo que el AIP no publica. Por defecto las zonas aparecen solas cuando la ruta o el Direct-To pasa por ellas (o a menos de 1 nm), y el panel de ruta lista las zonas cruzadas; en Capas se puede elegir «Todas las zonas». Puedes importar tus propios .kml o .kmz desde Capas; se guardan en el dispositivo.
- **Cartas del AIP Chile** (DGAC, Vol. I AMDT 68 y Vol. II AMDT 104): al abrir un aeródromo chileno se ven sus VAC, planos, aproximaciones (IAC), SID, STAR y AD 2, con visor con zoom, enlaces a METAR/TAF/NOTAM y opción de guardarlas para usar sin conexión. 55 aeródromos y helipuertos, 990 páginas en `public/aip/`.
- **METAR, TAF y NOTAM en vivo** en la ficha de cada aeródromo (ruta `/api/aero/[icao]`): METAR decodificado con categoría VFR/MVFR/IFR, TAF por grupos (si el aeródromo no emite TAF, se muestra el más cercano hasta 45 NM) y NOTAM vigentes con cierres resaltados. Fuentes: NOAA Aviation Weather Center; NOTAM desde IFIS de la DGAC (aipchile.dgac.gob.cl, página pública) y, si no responde, la FAA (DINS y NOTAM Search). La última consulta queda guardada para verla sin conexión.
- **Carta de salida sobre el mapa**: al armar una ruta que sale de un aeródromo chileno (o hacer Direct-To a uno), su carta visual aparece georreferenciada y desvanecida bajo la ruta, con control de opacidad y selector de carta en Capas. 152 cartas a escala (VAC, IAC, planos y las rutas visuales del TMA Santiago) de 31 aeródromos, ubicadas con los rótulos de la cuadrícula (`scripts/georef.py` genera `public/aip-geo/` y `public/data/aip-geo.json`).
- **Windy y viento en ruta**: botón Windy en el mapa con el mapa de Windy incrustado (viento, lluvia, nubes y temperatura por altura); se carga solo al abrirlo. En el editor de ruta, «Viento en ruta» pide el viento pronosticado a la altitud planificada en el centro de cada tramo y calcula rumbo a mantener (HDG), velocidad sobre tierra (GS) y tiempo. Fuente: Open-Meteo (gratis, uso no comercial). Con la variable de entorno `WINDY_POINT_FORECAST_KEY` (plan Professional de Windy) usa la Point Forecast API de Windy.
- **Altitud recomendada según el viento**: en Ruta, «Recomendar altitud con el viento» compara las altitudes de crucero posibles (niveles de la tabla que libran el terreno o respetan la aerovía, hasta la «Altitud máxima») y muestra el tiempo de cada una con el viento de cada lugar a la hora en que se pasa, incluido el ascenso. Descarta primero las que tienen más hielo, nubes (VFR) o SIGMET, cuenta 5 min por cada zona prohibida, restringida o peligrosa, y elige la más rápida; menos de 2 min no justifica subir. Una sola consulta trae todas las altitudes (Open-Meteo; si el servidor no tiene cupo, la hace el equipo). Los SIGMET salen de NOAA (`/api/sigmet`). El viento sale del **GAMET de MeteoChile** mientras está vigente (zona más cercana, bajo FL150) y del modelo en lo demás; un botón cambia entre ambos y cada altitud muestra el tiempo con los dos. `/api/gamet` lee el archivo público que usa la web de MeteoChile, sin ejecutarlo (`src/lib/gamet.ts`); los peligros de la Sección I se muestran, pero no entran al cálculo. Lógica en `src/lib/alt-advice.ts`, `winds-aloft.ts` y `leg-levels.ts`; pruebas con `npm test`.
- **Elegir SID al salir y STAR/IAC al llegar**: al poner como salida de la ruta un aeródromo con SID codificadas se abre de inmediato la lista para elegir una (con filtro por pista); al poner el destino, pide STAR y/o aproximación y las suma al final. Se puede omitir y cambiar después con los botones del editor de ruta. Si el aeródromo no tiene procedimientos, no pregunta.
- **SID, STAR y aproximaciones cargables**: 545 procedimientos RNAV de 28 aeródromos, sacados de las tablas de codificación del AIP. Al elegir uno se cargan sus puntos en la ruta con función (IAF, IF, FAF, MAPt) y restricciones de altitud y velocidad; la aproximación frustrada se muestra aparte. Se puede reemplazar la ruta o añadir el procedimiento (p. ej. STAR + IAC). Los 1.113 puntos significativos del AIP se pueden buscar al armar la ruta y mostrar como capa.
- **Explorar**: ficha de cada aeródromo con elevación, pistas y frecuencias.
- **Modo demo** (Perfil) que simula un avión a 105 kt, para probar en tierra. Sin posición previa, la app parte en Tobalaba (SCTB), Santiago.
- **Calles de rodaje** al acercarse a un aeródromo (desde zoom 12,5): rodajes en amarillo con su letra (negro sobre amarillo, como en las cartas de aeródromo), pistas con su designación y plataformas. Vienen de OpenStreetMap a través de las teselas vectoriales de OpenFreeMap (capa `aeroway`), en todo el mundo y sobre cualquier mapa base. Se incluyen en las descargas sin conexión alrededor de los aeródromos de la ruta. La carta oficial (ADC) sigue en la ficha del aeródromo para comparar.
- **Aerovías**: al armar una ruta con SID y/o STAR o aproximación, FlyWithFer busca la ruta por aerovías del AIP (ENR 3, `public/data/aip-airways.json`, generado con `scripts/airways.py`) entre el fin de la SID y el inicio de la llegada, carga la recomendada y en Ruta → «Aerovía» muestra hasta 3 alternativas, bajas o altas (FL245+), o directo. Prefiere seguir por la misma aerovía y descarta desvíos grandes. No considera aún el sentido único ni los niveles de cada tramo.
- **Bienvenida con dos modos**: al abrir por primera vez se elige «Navegación» (vuelo real: GPS, mapas sin conexión, grabar) o «Simulador» (Flight Simulator: posición desde el puente, plan .PLN). Cada modo muestra solo lo suyo; se cambia en Perfil, y se puede pedir que pregunte cada vez.
- **Cámaras de la DGAC** en la ficha de los aeródromos chilenos que las tienen (última foto de cada cámara, se actualiza cada minuto; tocar para verla en grande). `/api/cams/[icao]` lee la página pública de IFIS y `/api/cams/img` sirve las fotos.
- **NOTAM sobre el mapa**: al acercarse a un aeródromo se leen sus NOTAM vigentes y los rodajes cerrados se pintan en rojo con «✕», las pistas cerradas en rojo con cruces y las restringidas (precaución, trabajos) en naranja. Tocar un tramo muestra el NOTAM. Se vuelve a consultar cada 5 minutos y las marcas aparecen o se quitan solas según la vigencia. El lector (`src/lib/notam-parse.ts`) entiende formato OACI en inglés y textos en español; no marca NOTAM que solo afectan equipos (ILS, luces, PAPI).
- **Modo sin conexión completo** (botón ⤓ del mapa o Perfil → «Usar sin conexión»). Antes de volar se descarga al teléfono: la app y los datos (aeródromos, zonas, SID/STAR/IAC, puntos y cartas georreferenciadas), las cartas AIP de la ruta o de todos los aeródromos, y el mapa de fondo del corredor de la ruta (±5 a ±40 NM) o de la zona visible, en cualquier estilo, con el relieve para la vista 3D. Muestra el peso estimado antes de bajar, el progreso, lo descargado con su peso y fecha, y permite borrarlo. «Preparar el vuelo» baja todo lo de la ruta con un toque. El service worker (`public/sw.js`) sirve teselas, estilos, fuentes y cartas desde lo descargado cuando no hay señal. Tope de 15.000 teselas por descarga.

Los rumbos son verdaderos (°T). Es una ayuda de conciencia situacional, no un instrumento certificado.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · Tailwind CSS 4 · MapLibre GL 6 · Geolocalización del navegador.
Sin backend por ahora: todo el estado vive en `localStorage`.

## Desarrollo

```bash
npm install      # también copia el worker de MapLibre a public/maplibre
npm run dev      # http://localhost:3000
npm run build && npm start
```

La geolocalización exige HTTPS fuera de `localhost`. Para probar en el teléfono, despliega (por ejemplo en Vercel) o usa un túnel HTTPS.

## Estilo de la interfaz

Los colores salen del logo y viven en `src/app/globals.css` (noche y día). El azul es para lo que se toca; el magenta se reserva para la ruta y el destino, como en los EFB. Textos en Instrument Sans; cifras e identificadores en Saira Semi Condensed (`font-mono`), con números de ancho fijo. Lo que flota sobre el mapa usa `.float`, los interruptores `.switch` y las casillas de una lista `.check`.

## Datos

`public/data/airports.json` se genera desde [OurAirports](https://ourairports.com/data/) (dominio público):

```bash
# descarga airports.csv, runways.csv y airport-frequencies.csv en una carpeta, luego:
npm run data:airports -- <carpeta>
```

Capa «Aeródromos de Chile» (`public/data/capas/aerodromos-chile.json`): `node --experimental-strip-types scripts/build-capas.mjs` la arma con los JSON que sacan del AIP los scripts `scripts/aip-*.py` (radioayudas de GEN 2.5 con `aip-navaids.py`, puntos visuales de ENR 7.8 con `aip-vfr-points.py`, zonas de ENR 5.1, ENR 5.5 y 5.3.2, CTR y ATZ de ENR 4.1 / AD 2.17 con `aip-ctr.py`, y aeródromos de AD 3.1 con `aip-ad3.py`). Todo lo que el AIP publica sale de ahí y su copia en `scripts/capas/aerodromos-chile.kmz` (DGAC) se borra; del KMZ quedan solo los puntos visuales sin coordenadas en el AIP, las ATZ sin límites publicados (SCLC, SCCV, FIZ SCSN), las radioayudas y aeródromos que el AIP no lista, y la región, uso y contactos de cada aeródromo («Información adicional» de la ficha). En la ficha, elevación y largo × ancho de pista: AIP, luego DGAC, luego OurAirports. Los aeródromos de la capa que ya están en la base no se dibujan dos veces.

Mapas: OpenFreeMap / OpenStreetMap, OpenTopoMap y Esri World Imagery, con sus atribuciones.

## Cartas AIP

Las imágenes de `public/aip/` y el índice `public/data/aip-index.json` se generaron desde los PDF del AIP con `pdftotext` y `pdftoppm` (180 ppp, WebP). Al publicarse una nueva enmienda hay que regenerarlas.

Los procedimientos (`public/data/aip-procs.json`) y los puntos (`public/data/aip-points.json`) salen del texto de los PDF: las listas «LISTA DE COORDENADAS» y las tablas de codificación de cada SID, STAR e IAC. Los procedimientos convencionales (VOR, ILS) no tienen tabla: de esas cartas se listan los fijos con nombre (`public/data/aip-chart-fixes.json`) para añadirlos a mano. Los tramos en arco (RF) se dibujan como rectas.

## Microsoft Flight Simulator 2020

- `puente-msfs/` es un programa chico para el PC del simulador (Node.js + [node-simconnect](https://github.com/EvenAR/node-simconnect)). Lee por SimConnect latitud, longitud, altitud, velocidad sobre el suelo, track, rumbo, velocidad vertical e IAS 5 veces por segundo y los envía por WebSocket en `ws://<PC>:8765/sim`.
- En el mismo PC, FlyWithFer se conecta a `ws://localhost:8765/sim` (Perfil → «Microsoft Flight Simulator»). En el celular, el puente sirve FlyWithFer en `http://<IP del PC>:8765/simulador` (hace de intermediario con la dirección de Vercel), porque una página https no puede abrir un WebSocket sin cifrar a otro equipo de la red.
- `iniciar.bat --simular` manda un avión de prueba sin el simulador.
- Ruta → «Plan para Flight Simulator (.PLN)» exporta la ruta (con los puntos de SID, STAR e IAC como puntos de usuario) para cargarla en el planificador del simulador.
- Perfil ofrece `public/puente-msfs.zip`; regenerarlo con `npm run puente:zip` al cambiar el puente.

## Sin conexión

- `src/lib/offline.ts` descarga con la Cache API en cachés `rumbo-offline-*` (una por mapa, más `app`, `charts` y `base` para estilos y fuentes). Los metadatos van en `localStorage` (`rumbo.offline`).
- `public/data/offline-manifest.json` lista los archivos propios con su peso. Regenerarlo con `npm run data:offline` después de cambiar datos o cartas.
- Las teselas se guardan con una clave estable (sin subdominio a/b/c ni versión de OpenFreeMap), así siguen sirviendo aunque cambie la versión del planeta.
- Respetar las políticas de uso de los servidores de teselas: la descarga es por zona y con tope, no masiva.

## Estructura

- `src/app/(tabs)/` pestañas Mapa, Explorar, Vuelos, Comunidad y Perfil.
- `src/components/app-shell.tsx` mantiene el mapa montado entre pestañas.
- `src/components/nav-provider.tsx` GPS, modo demo, destino, ruta, grabación y ajustes.
- `src/components/nav-map.tsx` mapa y capas propias.
- `src/lib/geo.ts` distancias, rumbos y ortodrómicas; `src/lib/airports.ts` carga, búsqueda y cercanos.

## Próximos pasos

Espacios aéreos y cartas (OpenAIP), declinación magnética, cuentas de usuario y comunidad.

## Rendimiento

- `public/data/airports.json` trae solo los aeródromos medianos y grandes del mundo y todos los de Sudamérica (14 mil, 535 KB comprimido). Las pistas pequeñas de otros continentes están en `airports-world.json` y se descargan recién al buscar.
- Medido con CPU de teléfono simulada (4× más lenta): antes el mapa aparecía a los ~3,6 s y la página quedaba trabada ~6,6 s; ahora el mapa aparece a los ~2,1 s y queda trabada ~3,5 s. Al abrir se descargan 0,67 MB de datos en vez de 1,9 MB.
