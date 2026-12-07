# Fase 10: SEO y redes sociales

> Movido a `done/` el 06/12/2026: lo que quedaba abierto pasó a [`PENDIENTES.md`](../PENDIENTES.md) y lo que hay que probar a mano, a `PRUEBAS.md` (eliminado el 06/12/2026).

Objetivo: que la gente encuentre el sitio buscando partidas o jugadores, y que compartir una partida en redes, Discord o WhatsApp se vea bien y traiga visitas. Para más adelante, cuando el visor y las partidas online estén estables.

## Base técnica
Hoy las páginas de jugador (`/p/<id>`) y de partida (`/m/<id>`) se arman en el navegador: los buscadores y las vistas previas de redes ven una página casi vacía. Lo primero es que el servidor entregue el contenido y los metadatos.

- [x] Metadatos por página con `generateMetadata` (título, descripción, URL canónica): portada, jugador (nombre) y partida (si ya está guardada). Desde el 25/11/2026 la descripción de la partida lleva mapa, modo, tamaño, duración, jugadores con ELO y ganadores (`src/lib/matchMeta.ts`).
- [x] Renderizar en el servidor lo esencial de `/p/<id>` y `/m/<id>` (datos del jugador, resumen de la partida) para que sea indexable; el visor sigue siendo del lado del cliente. Hecho el 02/12/2026: `page.tsx` pide los datos (con la caché de aoe2companion) y se los pasa a `ProfileView` o `MatchView`.
- [x] `robots.txt` y `sitemap.xml` (por ahora el sitemap solo tiene la portada; `/r/` lleva `noindex`):
  - Indexar: portada, jugadores, partidas online.
  - **No indexar** replays subidos (`/r/<id>`, son privados o de enlace) ni páginas de gestión: `noindex` además de excluirlos del sitemap.
- [x] Sitemap dinámico: incluye las últimas 1000 partidas guardadas y, desde el 25/11/2026, sus jugadores (hasta 2000): el de la copia bajada y, en las partidas guardadas desde entonces, todos (se guarda el `profile_id` de cada jugador).
- [-] Datos estructurados (JSON-LD): descartado por ahora. Google retiró en noviembre de 2024 el cuadro de búsqueda de sitelinks (lo único que daba `SearchAction`), y `BreadcrumbList` o `Event` no suman con dos niveles de páginas. Revisar si aparecen páginas por mapa o civilización
- [x] URLs legibles: `/m/516586396-black-forest-4v4` (`src/lib/matchSlug.ts`). Hecho el 06/12/2026: solo el número identifica la partida; con la partida guardada, cualquier otra forma redirige (308) a la canónica y conserva `?t=` y `?p=`. Sin nombres de jugadores en la dirección
- [→] Rendimiento (Core Web Vitals): imágenes con tamaño fijo, fuentes autoalojadas (ya), cargar el visor y los sprites solo cuando se usan, medir con Lighthouse en CI
- [x] Página 404 útil, con buscador

## Compartir en redes
- [x] Open Graph y Twitter Cards generales (`SITE_URL`, imagen `og.jpg` 1200×630)
- [x] Open Graph propio de cada partida y jugador (título y descripción; la imagen sigue siendo la general)
- [x] **Imágenes de vista previa generadas** (`opengraph-image.tsx` en `/m/` y `/p/`, `src/lib/ogImage.tsx`, 1200×630, estilo pergamino). Partida: modo, mapa, duración y equipos con color, civilización, ELO y resultado. Jugador: nombre, país, partidas y ELO y % de victorias por modo. Caché HTTP de 1 h. Falta el minimapa en miniatura y las civilizaciones más jugadas. Plan original:
  - Partida: mapa en miniatura (minimapa isométrico), jugadores con civilización y color, duración y ganador.
  - Jugador: nombre, país, ELO por modo, civilizaciones más jugadas.
  - Cacheadas por partida y por jugador.
- [x] Botón "Compartir" en `/m/` y en `/r/` públicos (`ShareMenu`): menú nativo del celular si existe (`navigator.share`), copiar enlace, WhatsApp, X, Reddit y Telegram con enlaces simples (no se carga nada de esos sitios)
- [x] Abrir en un momento: `?t=<segundos>` en `/m/` y `/r/`
- [x] Compartir **un momento** desde el visor: botón "Compartir momento" que copia el enlace con `?t=` (sin el `#k=` de gestión)
- [→] Vista previa de Discord bien armada (Discord usa Open Graph; probar color de tema y tamaño de imagen)
- [x] Insertar el visor en otros sitios: `/embed/m/<id>` y "Copiar código para insertar" en el menú Compartir. Hecho el 06/12/2026: portada liviana hasta que alguien le da play, controles básicos, enlace de vuelta en el momento que se está viendo y aviso legal. La rueda del mouse desplaza la página de afuera (Ctrl + rueda hace zoom). Solo partidas online ya guardadas: los replays subidos no se insertan
- [→] Clips: exportar un fragmento a video o GIF para redes (se apoya en la fase 5)

## Contenido que trae búsquedas
- [→] Páginas por mapa y por civilización con estadísticas agregadas de las partidas vistas (win rate, duración media, build orders comunes)
- [→] Partidas destacadas de jugadores de ELO alto en la portada (se actualiza solo)
- [x] Guías cortas en `/guides`: dónde están los replays, cómo leer el análisis, qué es APM. Hecho el 06/12/2026, en los dos idiomas, en el sitemap y enlazadas desde la portada y el pie
- [x] Interfaz en español e inglés según el navegador, con selector
- [→] `hreflang` y URLs por idioma si hace falta para buscadores

## Medición
- [→] Google Search Console y Bing Webmaster Tools (verificación por DNS)
- [→] Analítica respetuosa de la privacidad (Plausible o Umami, sin cookies) para no necesitar banner de consentimiento
- [→] Registrar qué se comparte (botones usados, vistas que vienen de enlaces compartidos)

## Manual (tuyo)
- [→] Dominio definitivo (lo pide todo lo de arriba: canónicos, sitemap, Search Console)
- [→] Nombre del proyecto (ver `docs/LEGAL.md`: las reglas de Microsoft piden no usar el nombre del juego en el título)
- [→] Cuentas del proyecto en redes (X, Reddit, Discord) si se quiere tener presencia propia
