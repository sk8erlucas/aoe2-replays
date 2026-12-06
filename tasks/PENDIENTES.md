# Pendientes

Lista general de lo que falta, separado entre lo que necesita una decisión o acción tuya y lo que se puede avanzar sin vos. Las pruebas a mano (navegador, celular, Safari, Docker) están en [`PRUEBAS.md`](./PRUEBAS.md).

Planes abiertos, con más detalle: [10 SEO y redes](./10-seo-y-redes.md), [11 apertura pública](./11-apertura-publica.md), [13 cuentas](./13-cuentas.md) y [27 build order y AoE2 Overlay](./27-build-order-y-overlay.md). Los terminados, o con poco pendiente, están en [`done/`](./done/): lo que les quedaba abierto pasó a esta lista (el 25/11/2026, y el 30/11/2026 los planes 08, 18 y 26).

## Manual (necesita tu decisión o acción)
| Tema | Qué hace falta | Bloquea |
|---|---|---|
| CAPTCHA | Crear claves de Cloudflare Turnstile (sitio + secreto) | Protección de subidas anónimas |
| Correo (Resend) | Crear la cuenta, verificar el dominio y generar `RESEND_API_KEY` | Recuperar la contraseña y verificar emails ([13](./13-cuentas.md)) |
| Backups | Crear un bucket S3 privado y activar los backups de la base en Dokploy ([DEPLOY](../docs/DEPLOY.md#backups)) | Perder replays subidos si falla el servidor |
| GitHub | Protección de `main`, secret scanning, reporte privado de vulnerabilidades, Dependabot alerts, etiquetas `good first issue`, campo "website", imagen de vista previa (Settings → Social preview) y primer Release (`v0.1.0`) | Colaboradores |
| Ilustraciones | Decidir si se encargan o se hacen propias (estilo grabado, ver [DESIGN](../docs/DESIGN.md)). El logo ya está | Portada final |
| Replays de prueba | Uno de versión 66/67 (si todavía se puede conseguir) y el del reporte de "aldeanos a oro" ([15](./done/15-orientacion-chat-y-herramientas.md#aldeanos-a-oro)) | Probar los parches viejos; ese reporte |
| Docker local | El build de imágenes falla por certificados SSL en esta máquina (antivirus o proxy que intercepta HTTPS). Postgres local sí funciona | Probar las imágenes antes del deploy |
| Legal | Leer reglas de contenido de fans de Microsoft ([LEGAL](../docs/LEGAL.md)) | Lanzamiento |
| Dominio propio | Opcional: hoy la web está en aoe2replays.sitemaster.com.ar (`SITE_URL`) | SEO, Search Console |
| Parser upstream | Decidir si se proponen los parches de 68.9 a `mgz` (con tu cuenta) | |
| Video del overlay | Si se hace una versión en inglés del video de AoE2 Overlay, usarla en la interfaz en inglés | |
| Decisiones abiertas | Hosting definitivo ([DECISIONS](../docs/DECISIONS.md)). Ya decidido: expiración 30 días, tamaño 30 MB, sin publicidad, el nombre queda | |

## Automático (se puede avanzar sin vos)

### Motor del visor (estimaciones)
- [ ] **Peleas**: que empiecen cuando en el juego (responder al que pega desde lejos, el asedio dispara solo, unidades que se juntan antes de atacar); monjes, regeneración, Química y Balística, altura, aldeanos que reparan ([25](./done/25-bosques-flechas-y-soldados.md), [26](./done/26-vida-y-muertes.md)).
- [ ] **IDs sin vincular**: soldados entrenados sin ID (Dekaryn: 43 de 107) y "sin tarea" alto en algunos momentos (francos a los 35 min: 38 de 89). Revisar `#planIds` ([19](./done/19-unidades-y-edificios-destruidos.md), [21](./done/21-recorridos-constructores-y-paneles.md)).
- [ ] `SPECIAL` con `order_id` 8 (grupos de aldeanos, sin objetivo) y 1 (militares): sin identificar ([23](./done/23-recursos-cancelaciones-y-exactitud.md)).
- [ ] Colas con Shift: lo que se encola después de recolectar o pelear contra unidades se descarta (recolectar no termina en el motor), y el primer byte de los 6 que saltea `mgz` en `MOVE` (vale 1 en pocos casos) está sin identificar. Una cola que el jugador corta con otra orden deja cimientos sin constructor, que se levantan solos como antes.
- [ ] Curación: unidades en guarnición, monjes y regeneración (las barras de vida solo bajan).
- [ ] Recorridos: edificios y acantilados como obstáculos; árboles talados que abren paso ([21](./done/21-recorridos-constructores-y-paneles.md)).
- [ ] **Murallas en escalera** (ángulos que no son rectos ni a 45°) y **superpuestas** entre jugadores: reproducir cómo el juego arma las diagonales ([25](./done/25-bosques-flechas-y-soldados.md)).
- [ ] Ingresos que no se modelan: comercio, reliquias, pesca, bonus de civilización (se ven como `drift` positivo) ([23](./done/23-recursos-cancelaciones-y-exactitud.md)).
- [ ] Niebla: visión aliada solo con Cartografía en partidas sin equipo compartido, y lo explorado más fino ([24](./done/24-niebla-viajes-y-video.md)).
- [ ] Cargas visibles en el sprite de los aldeanos.
- [ ] Costo del motor (~2-5 s en partidas largas de 8): si molesta en celulares, armar la partida en un Web Worker ([16](./done/16-animales-ids-y-video.md)).

### Visores y análisis
- [ ] **Puntajes**: compararlos con los del juego en una partida real y ajustar (reliquias, exploración y lo que el juego suma aparte) ([18](./done/18-visores-de-partida.md)).
- [ ] Configurar los visores: elegir y ordenar, guardarlo, versión compacta en celular ([18](./done/18-visores-de-partida.md)).
- [ ] Más estadísticas por jugador (build orders, APM promedio: piden bajar y procesar sus replays) y partidas destacadas de ELO alto en la portada ([09](./done/09-partidas-online.md), [10](./10-seo-y-redes.md)).

### Gráficos y sonido
- [ ] Partir las páginas `b-*-other` del atlas (muros, puertas y edificios únicos juntos, ~23 MB decodificadas en Alta) por tipo de edificio. Necesita otra corrida del extractor (~1,5 h) ([14](./done/14-calidad-grafica.md)).
- [ ] Granjas con el gráfico del juego (otro formato, no SLD) y sonidos del juego (bancos de Wwise): avanzar de edad, chat, construir ([08](./done/08-experiencia-de-juego.md)).
- [ ] Puertas abiertas y cerradas según las unidades que pasan ([08](./done/08-experiencia-de-juego.md)).
- [ ] Rehacer las capturas (`public/images/visor`, `og.jpg`, `docs/screenshots`) con la orientación nueva, y dejar el grabador del video demo en `tools/` ([15](./done/15-orientacion-chat-y-herramientas.md), [16](./done/16-animales-ids-y-video.md)).
- [ ] Revisar el peso de la portada y las capturas en celular ([14](./done/14-calidad-grafica.md)).

### Web e infraestructura
- [ ] Tests de la API que faltan: vincular y seguir jugadores, avisos y descarga de partidas, con respuestas falsas de aoe2companion y Microsoft (`apps/web/test-api`) ([13](./13-cuentas.md)).
- [ ] Caché y límites compartidos (Postgres o Redis) si hay más de una instancia de la web; cola de parseo y descargas si se vuelve lento ([09](./done/09-partidas-online.md), [11](./11-apertura-publica.md)).
- [ ] Más adelante: TypeScript 7 y Node 24 LTS; si se adopta el React Compiler, prender sus reglas de lint ([12](./done/12-next-16.md)).
- [ ] Sacar el `override` de `effect` cuando Prisma suba su versión (revisado el 05/12/2026: Prisma 7.10.1, y también la 8.0.0-rc.40, siguen con `effect` 3.20.0) ([11](./11-apertura-publica.md)).

### Parser
- [ ] Probar contra la primera versión del juego con un save distinto de 68.9 (hoy se parsea y se marca `untested_version`).

## Hecho el 06/12/2026
- **Tests de la API en el CI** ([13](./13-cuentas.md)): `npm run test:api` levanta el build contra un Postgres de prueba, con un parser falso y sin salida a internet. 20 tests: subida y sus límites, replay privado igual a uno inexistente, vencimiento y limpieza, cuentas, sesiones, pedidos desde otro sitio, reclamo de replays, favoritos y borrado de cuenta; también las direcciones de partidas, el visor insertado y las guías.
- **Direcciones legibles** ([10](./10-seo-y-redes.md)): `/m/522595678-black-forest-4v4`. Los enlaces viejos redirigen y conservan el momento.
- **Visor para insertar en otros sitios** ([10](./10-seo-y-redes.md)): `/embed/m/<id>`, con el código en el menú Compartir. Es lo único que se puede poner en un `<iframe>`.
- **Guías** ([10](./10-seo-y-redes.md)): `/guides`, tres guías cortas en español e inglés.
- El menú Compartir ya no se corta contra el borde derecho.

## Hecho el 05/12/2026
- **Build order paso a paso** ([27](./27-build-order-y-overlay.md)): pestaña "Build order" en el panel del visor con la apertura de cada jugador, un paso cada 15, 30 o 60 s o por aldeano: aldeanos por tarea (estimado), lo que cambió y las órdenes agrupadas (exactas); la hora salta a ese momento y el paso actual se resalta. Cálculo en `buildOrder.js` (`buildOrderSteps`), con tests.
- **Exportar a AoE2 Overlay**: "Abrir en AoE2 Overlay" manda la apertura (hasta Feudal, Castillos o un minuto) a la página de importación del overlay, comprimida en el fragmento del link; también copiar o descargar el JSON en el formato de la comunidad. Del lado del overlay, la rama `feat/importar-desde-replays` agrega `/estrategias/importar`.

## Hecho el 03/12/2026
- **Órdenes con Shift**: el parser lee si `MOVE`, `ORDER` y `BUILD` se dieron con Shift (`queued: true`, un byte que `mgz` salteaba; ver el [README del parser](../services/parser/README.md)). En el motor (`#holdQueued`, `unit.shiftQueue`): un aldeano que construye y tiene una orden encolada la hace cuando termina (casa y después árboles), un aldeano que encola varias casas las construye una tras otra (las siguientes quedan como cimientos hasta que llega), un tramo de camino encolado sale cuando termina el anterior, y el asedio que encola varios edificios pasa al siguiente cuando cae el primero (la regla del asalto ya no adelanta esos). Medido: de los aldeanos con "construir y después Shift", seguían construyendo 5 s después 19 de 72 antes y 69 ahora (en `522595678`, 16 → 142 de 144); los edificios a los que no iba nadie bajaron de 145 a 48, de 98 a 24 y de 91 a 6 en tres partidas, sin cambiar lo que tarda el motor. Las partidas online guardadas se vuelven a parsear al abrirlas (`MATCH_PARSER_REVISION` 4); los replays subidos antes no traen el dato y siguen como antes (la regla de los 3 s entre construcciones).
- **Barras de vida**, como en el juego: sobre las unidades y edificios que perdieron vida en las peleas que estima el motor (`Replay.healthAt`, `health` en `stateAt`), y sobre los edificios en obra. Selector "Vida" en la barra del visor (heridos, todos o ninguno), tecla `H`, guardado en el navegador y también en el video; el tooltip muestra el % (estimado). Nada se cura todavía: monjes, regeneración y la guarnición quedan en **Peleas**.
- **Animales que desaparecían antes de tiempo** (reporte de la partida `525175086`): los cazadores que terminan su animal ya no se pasan solos a uno que el jugador nombra en una orden más de 10 s después (lo lleva a casa o manda a alguien a comerlo entonces), y ese animal tampoco se pudre mientras (`#laterUse`, `LATER_USE_MS`). Medido en 6 partidas: de 94 animales que el motor sacaba antes de que una orden los use a 27, y esos por segundos, no minutos (en `525175086`: de 16 a 2; un cerdo se comía a las 2:55 y el jugador lo arreaba a las 6:17 y lo comía a las 10:57).
- **Tapir, carpincho, guanaco y serpiente** (animales nuevos sin nombre en aocref): el tapir es un jabalí (75 de vida, ataca, 340 de comida) pero el motor no lo reconocía y los cazadores iban solos al siguiente tapir vivo. Nombres en el parser (`reference.py`) y en `LEGEND_FIXES` para las partidas ya guardadas; el carpincho se arrea como las ovejas.

## Hecho el 02/12/2026
- **`/p/<id>` y `/m/<id>` desde el servidor** ([10](./10-seo-y-redes.md)): la página del jugador llega con el perfil, los rankings, lo que más juega y las últimas 20 partidas en el HTML (las fechas se escriben en el navegador, con su zona horaria). La de la partida llega con el mapa, la descripción y los jugadores con enlace a su perfil, que se ven mientras carga el visor. Si aoe2companion falla al armarla, el navegador la pide como antes.
- **CI**: `npm audit` fallaba por un aviso crítico de `cross-spawn` (≤ 7.0.6, vía Prisma y ESLint); el lockfile sube a 7.1.2, y `typescript-eslint` a 8.74 por un aviso moderado de `minimatch`.
- **Castillos y torres contra edificios**: el que su jugador manda a tirarle a un edificio enemigo (con vida en los datos del juego) le saca vida con sus flechas, las de la guarnición incluidas, hasta que cae o recibe otra orden (`#orderShooters`, `#autoFight`); las flechas se dibujan hasta entonces, no solo 25 s. Medido en `522846419` y `522363603`: hay 8 y 0 órdenes así, todas de castillos sobre murallas, y no cambia cuántos edificios caen (116 y 59) ni lo que tarda el motor: el jugador cambia de muralla cada uno o dos segundos y esas murallas ya caían por la regla del asalto (castillo sobre muralla). Se nota con órdenes largas sobre casas, torres o centros urbanos.

## Hecho el 30/11/2026
- **Chat y avisos sobre el mapa**, como en el juego: abajo a la izquierda, arriba del minimapa, cada línea con la hora, la muestra de color y el nombre del jugador; lo que escriben (con "(equipo)" si fue al equipo), cuando cada uno llega a una edad (exacto con los avisos del juego, estimado sin ellos) y cuando abandona. Cada línea dura unos 10 s reales a cualquier velocidad y se desvanece. Botón "Chat" y tecla `C`, guardado en el navegador; si está prendido sale también en el video. Cálculo en `notices.js` (`messageFeed`, `visibleFeed`, `feedWindow`), con tests.
- **Planes cerrados**: 08 (experiencia de juego), 18 (visores) y 26 (vida y muertes) pasaron a [`done/`](./done/); lo abierto está en esta lista.

## Hecho el 26/11/2026
- **Vida de los edificios**: caen cuando sus atacantes les sacan la vida, con la armadura del juego; la regla del asalto queda de respaldo ([26](./done/26-vida-y-muertes.md)).
- **Flechas con guarnición**: cada unidad adentro de un castillo, torre o centro urbano suma una flecha.
- **Perfiles ocultos** a pedido del jugador (`HIDDEN_PROFILES`, ver [DEPLOY](../docs/DEPLOY.md)): sin página, búsqueda, vista previa, sitemap ni seguidores; sus partidas siguen. La página de privacidad explica cómo pedirlo.
- **APM del momento** en la pestaña Resumen del panel ([18](./done/18-visores-de-partida.md)).
- **Lo que más juega cada jugador** en su perfil: civilizaciones y mapas con partidas y % de victorias, sobre las partidas cargadas.

## Hecho el 25/11/2026
- **Limpieza de `tasks/`**: 14 planes con poco pendiente pasaron a `done/`; lo abierto quedó en esta lista y las pruebas en [`PRUEBAS.md`](./PRUEBAS.md).
- **Mejoras del juego en la niebla y los viajes**: `game-data.json` trae ahora los efectos de visión, velocidad y carga, la clase de los edificios y lo que carga cada aldeano (los cazadores, 35). `Replay.attributeAt` los aplica: con Guardia y Patrulla del pueblo las torres y edificios ven más lejos, las edades suben la visión de exploradores y puestos, y con Carretilla y Carro de mano los aldeanos cargan más y caminan más rápido al depositar.
- **Descripción de las partidas** para buscadores y redes: mapa, modo, tamaño, duración, jugadores con ELO y ganadores ([10](./10-seo-y-redes.md)).
- **Velocidad con mejoras**: las unidades caminan con su velocidad del momento, con las mejoras de su jugador y los bonus de su civilización (Carretilla, Carro de mano, Crianza, Escuderos...) y la de su tipo mejorado.
- **Puntajes estimados**: pestaña "Puntaje" en el panel (militar, economía, tecnología y sociedad) ([18](./done/18-visores-de-partida.md)).
- **Jugadores en el sitemap** ([10](./10-seo-y-redes.md)).
- **Cimientos planificados** para todos los edificios: ya estaba desde el plan 21 (la obra arranca cuando llega el primer constructor).
- **Licencias de las dependencias** revisadas y registradas en [LEGAL](../docs/LEGAL.md) ([11](./11-apertura-publica.md)).

## Historial
Lo hecho en cada sesión está en su plan:
- 22/11/2026: vida y muertes ([26](./done/26-vida-y-muertes.md)); bosques, flechas y soldados ([25](./done/25-bosques-flechas-y-soldados.md)); mapa explorado y video ([24](./done/24-niebla-viajes-y-video.md)).
- 21/11/2026: niebla, viajes a depositar y video ([24](./done/24-niebla-viajes-y-video.md)).
- 20/11/2026: recursos por tipo, cancelaciones y población ([23](./done/23-recursos-cancelaciones-y-exactitud.md)).
- 19/11/2026: puertas, abandonos y pestañas ([22](./done/22-puertas-abandonos-y-pestanas.md)).
- 18/11/2026: recorridos, constructores y paneles ([21](./done/21-recorridos-constructores-y-paneles.md)); mejoras de unidades y visor ([20](./done/20-aldeanos-parados-y-visor.md)).
- 16/11/2026: unidades que faltan y edificios destruidos ([19](./done/19-unidades-y-edificios-destruidos.md)).
- 13/11/2026: murallas, jabalíes y granjas ([17](./done/17-murallas-jabalies-granjas.md)).
- 12/11/2026: exportar a video ([05](./done/05-video.md)), música, parser cerrado ([01](./done/01-parser.md)), plan de la web cerrado ([03](./done/03-web.md)).
- 11/11/2026: orientación, chat e IA ([15](./done/15-orientacion-chat-y-herramientas.md)); animales e IDs ([16](./done/16-animales-ids-y-video.md)); Next 16 ([12](./done/12-next-16.md)); favoritos ([13](./13-cuentas.md)).
- 10/11/2026: calidad gráfica y celulares ([14](./done/14-calidad-grafica.md)).
- 09/11/2026: cuentas ([13](./13-cuentas.md)).
- Antes: preparación, parser, prototipo, web, análisis, comunidad, diseño y partidas online ([`done/`](./done/)).
