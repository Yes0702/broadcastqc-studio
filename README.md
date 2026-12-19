# Programación Studio

Control de calidad (QC) y conversión de videos e imágenes **antes de programarlos en Broadsign** u otro sistema de señalización/broadcast. Todo se procesa **en el dispositivo** (FFmpeg WebAssembly + Canvas + Web Workers): los archivos de los clientes no se suben a ningún servidor y el hosting en GitHub Pages es gratuito.

> No se conecta con Broadsign: es el filtro previo. El flujo recomendado es **QC → (corregir/convertir) → QC del archivo final → programar**.

## Dos modos de trabajo

**Ejecutivos de cuenta → “Preparar y nombrar”.** Eligen el cliente, la fecha (se convierte sola en `AAMMDD`, p. ej. 18/12/2026 → `261218`) y la descripción. Arrastran las piezas y la app lee la medida real, propone la pantalla según las medidas registradas del cliente y arma el nombre:

```
261218_BOSI_20% CON ADDI SOLO HOY SANTA FE_(1153x769).jpg
AAMMDD_CLIENTE_DESCRIPCIÓN PANTALLA_(ANCHOxALTO).ext
```

1920×1080 se marca `(HH)` y 1080×1920 `(VV)` si el cliente lo usa. Si el cliente exige fps (p. ej. KFC a 15 fps en takeovers), el video se marca y se puede pasar a 15 fps ahí mismo. Descargan un ZIP con la carpeta `AAMMDD_CLIENTE_CAMPAÑA`.

**Programadores → “Validar entregas”.** Sueltan los archivos o el ZIP del ejecutivo. Se revisa la nomenclatura, que la fecha exista, que el cliente esté registrado, que la medida real coincida con la marcada (±5 px por defecto, ajustable), que coincida con la pantalla registrada y que respete los fps y duraciones del cliente. Se genera un informe y un ZIP corregido con los nombres sugeridos.

**Clientes y pantallas.** Cada cliente guarda su código, sus medidas (solo la medida, o con nombre de pantalla si hace falta), los fps obligatorios, las duraciones permitidas y las notas. La app “aprende” sola: cada entrega suma campañas y pantallas nuevas, y las pantallas más usadas se proponen primero. Los datos viven en el navegador; usa **Exportar/Importar** para que todo el equipo comparta las mismas medidas.

**Pantallas Broadsign.** Carga el *Loop Snapshot Report* exportado en CSV desde Broadsign Control Administrator. Broadsign no trae la resolución en ese reporte, así que la medida de cada frame se deduce de HH/VV en el nombre de la pantalla, del tipo de frame (P1 = completa, P2.1/P2.2 = media pantalla, Banner) y de las medidas registradas del cliente. Muestra las medidas por formato de todos los clientes o de uno, descarga el inventario en Excel, guarda las medidas en el cliente y marca los artes programados en un frame de otra medida (cuando el nombre del arte trae la medida, p. ej. “960 X 1080”).

**Importar pantallas desde Excel o CSV.** En “Clientes y pantallas” se puede cargar una parrilla .xlsx o .csv: se leen los nombres de Broadsign con la medida (`INS_BOG_Cliente_Tienda_LED 2X2 (512x512)`) o una tabla con columna RESOLUCIÓN, y cada hoja se asigna a un cliente.

## Qué detecta

| Área | Detección | Cómo |
|---|---|---|
| Video | Lapsos en negro (inicio/fin vs. intermedios) | `blackdetect` |
| Video | Imagen congelada (configurable si el destino admite placas estáticas) | `freezedetect` |
| Video | **Frames colados / flash frames** (1–3 frames ajenos a la escena) | Señal de luminancia 64×36 por frame analizada en JS (más fiable que `scdet`, que no detecta flashes de 1 frame) |
| Video | Exposición (muy oscuro / quemado) y posible desenfoque | Histograma + varianza del Laplaciano sobre 12 muestras |
| Video | Bitrate por píxel bajo (falsa alta definición) | Metadatos |
| Técnico | Orientación/aspecto incompatible, resolución baja, rotación por metadatos, VFR, códec, formato de píxel (10 bits / 4:2:2), **HDR**, entrelazado, contenedor | `ffmpeg -i`, `vfrdet` |
| Contenido | **Duración fuera de pauta** (10/15/20/30 s ± tolerancia) | Metadatos |
| Audio | Ausencia de pista, silencios, sonoridad integrada (LUFS), true peak, clipping | `silencedetect`, `ebur128`, `astats` |
| Trazabilidad | SHA-256 del archivo analizado (< 400 MB) | WebCrypto |

Estado por archivo: **APROBADO / CON ADVERTENCIAS / RECHAZADO**. Cada hallazgo indica si la conversión lo corrige (`corregible`) o si hay que pedir otro archivo al cliente.

## Requisitos

- Node.js 20 o superior y npm.

## Uso local

```bash
npm install
npm run dev          # http://localhost:5173 (Vite envía COOP/COEP → motor multihilo)
```

Prueba de la versión de producción (incluye service worker y modo offline):

```bash
npm run build
npm run preview      # http://localhost:4173
```

`npm run dev` y `npm run build` copian automáticamente los núcleos de FFmpeg desde `node_modules` a `public/ffmpeg/` (no se versionan en git).

## Despliegue en GitHub Pages

1. Crea un repositorio nuevo y sube **el contenido de esta carpeta** a su raíz (el workflow debe quedar en `.github/workflows/deploy.yml` del repositorio).
2. En GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Haz push a `main`. El workflow compila y publica en `https://<usuario>.github.io/<repo>/`.

`vite.config.ts` usa `base: './'`, así que funciona con cualquier nombre de repositorio.

## Cómo funciona en GitHub Pages

GitHub Pages no permite configurar cabeceras HTTP. `public/coi-serviceworker.js` es un único service worker que:

1. Añade `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy` a las respuestas (la primera visita recarga la página una vez) para habilitar `SharedArrayBuffer` y el núcleo multihilo.
2. Cachea la app y el núcleo de FFmpeg (~32 MB, se descarga una sola vez) para usarla sin conexión como PWA.

Se usa un solo service worker porque dos en el mismo alcance se reemplazarían entre sí.

Si el aislamiento no se activa, o el dispositivo es iOS, se usa automáticamente el núcleo de **un solo hilo**.

## Limitaciones conocidas (medidas, no supuestas)

- **Velocidad** (medida en Chromium, 4 núcleos): QC completo de un video de 12 s ≈ 5 s; conversión de 12 s a 1080p H.264 CBR 8 Mbps ≈ 25 s en multihilo. En un hilo la codificación es ~2× más lenta, y en móviles bastante más.
- **Multihilo**: el núcleo `core-mt` se cae si FFmpeg pide más hilos que su pool, por eso todos los comandos usan `-threads` ≤ 4. Si aun así falla, la app reintenta automáticamente en un solo hilo, y un watchdog reinicia el motor si deja de responder 60 s.
- **H.265**: en el núcleo de un hilo `libx265` se bloquea, así que la app solo lo permite con el motor multihilo (donde sí funciona) y lo marca como experimental. Usa H.264 para pantallas.
- **WebM**: se codifica en VP8 + Vorbis. VP9 falla (un hilo) o se cuelga (multihilo), y Opus falla al pasar de mono a estéreo.
- **HDR → SDR**: no se convierte (el filtro `zscale` provoca un error en el núcleo). La app lo detecta y recomienda pedir una exportación SDR Rec.709.
- **Nitidez y exposición** son métricas orientativas: dependen del contenido (un fondo liso es "poco nítido" sin estar desenfocado).
- **Memoria**: los videos se montan con WORKERFS (FFmpeg los lee sin copiarlos a RAM), pero el resultado de la conversión sí se guarda en memoria. En móviles, los archivos de más de 250 MB muestran un aviso y se ofrece el QC ligero.
- **AVIF** solo aparece como formato de salida si el navegador puede codificarlo.
- **HEIC/TIFF** solo se abren si el navegador los soporta (Safari sí; Chrome no).

## Estructura

```
├── .github/workflows/deploy.yml   # CI → GitHub Pages
├── public/
│   ├── coi-serviceworker.js       # COOP/COEP + caché offline (un único SW)
│   ├── manifest.json, icons/      # PWA
│   └── ffmpeg/                    # (generado) núcleos st/ y mt/
├── scripts/copy-ffmpeg.mjs
└── src/
    ├── core/
    │   ├── ffmpegEngine.ts        # carga MT/ST, cola exclusiva, montaje WORKERFS
    │   ├── probe.ts               # metadatos desde `ffmpeg -i`
    │   ├── qcAnalysis.ts          # parseo de detectores + frames colados + Laplaciano
    │   ├── qcRules.ts             # reglas → hallazgos y semáforo
    │   ├── qcVideo.ts             # QC completo (1 pasada) y QC ligero
    │   ├── convert.ts             # perfiles de salida (CFR, CBR/VBR, loudness)
    │   ├── imageProcess.ts        # redimensionado/encuadre/codificación con Canvas
    │   ├── imageWorker.ts         # Web Worker con OffscreenCanvas
    │   ├── imageBatch.ts          # pool de workers, renombrado, ZIP
    │   ├── report.ts              # WhatsApp / HTML / PDF / TXT
    │   └── device.ts, format.ts, hash.ts, frameSampler.ts
    ├── presets/presets.ts         # presets y umbrales (editables, en localStorage)
    ├── components/                # interfaz
    └── store.ts                   # estado global
```
