# Pendientes

Todo lo que falta, en un solo lugar: lo que necesita una decisión o acción tuya y lo que se puede avanzar sin vos. Lo ya hecho está en [`done/HISTORIAL.md`](./done/HISTORIAL.md). No hay planes abiertos: los números enlazan al plan de [`done/`](./done/) con el detalle.

## Manual (necesita tu decisión o acción)
| Tema | Qué hace falta | Bloquea |
|---|---|---|
| CAPTCHA | Crear claves de Cloudflare Turnstile (sitio + secreto) | Protección de subidas anónimas |
| Correo (Resend) | Crear la cuenta, verificar el dominio y generar `RESEND_API_KEY` | Recuperar la contraseña y verificar emails ([13](./done/13-cuentas.md)) |
| Backups | Crear un bucket S3 privado y activar los backups de la base en Dokploy ([DEPLOY](../docs/DEPLOY.md#backups)) | Perder replays subidos si falla el servidor |
| GitHub | Protección de `main` (pull request y CI obligatorios), secret scanning y push protection (apagados al 06/12/2026), reporte privado de vulnerabilidades y Dependabot alerts (Settings → Advanced Security), etiquetas `good first issue` con algunos issues de esta lista, imagen de vista previa (Settings → Social preview) y primer Release (`v0.1.0`) ([11](./done/11-apertura-publica.md)) | Colaboradores |
| Secretos en el historial | Correr gitleaks sobre el historial de git (o activar el secret scanning de GitHub, que también lo revisa) ([11](./done/11-apertura-publica.md)) | |
| Servidor | Monitoreo y alertas (caída, errores 5xx, disco y memoria), tamaño máximo de petición en Traefik para subidas sin `Content-Length`, que `IP_HASH_SECRET` no sea el de ejemplo y que los logs de acceso de Traefik no guarden IPs ([11](./done/11-apertura-publica.md)) | |
| Ilustraciones | Decidir si se encargan o se hacen propias (estilo grabado, ver [DESIGN](../docs/DESIGN.md)). El logo ya está | Portada final |
| Replays de prueba | Uno de versión 66/67 (si todavía se puede conseguir) y el del reporte de "aldeanos a oro" ([15](./done/15-orientacion-chat-y-herramientas.md#aldeanos-a-oro)) | Probar los parches viejos; ese reporte |
| Comparar con el juego | Un video corto del juego reproduciendo una partida de `fixtures/` (o capturas con el minuto a la vista) y la lista de detalles que se ven distintos | Ajustar lo que los números no muestran: recorridos, peleas, animaciones |
| Docker local | El build de imágenes falla por certificados SSL en esta máquina (antivirus o proxy que intercepta HTTPS). Postgres local sí funciona | Probar las imágenes antes del deploy |
| Legal | Leer reglas de contenido de fans de Microsoft ([LEGAL](../docs/LEGAL.md)) | Lanzamiento |
| Dominio propio | Opcional: hoy la web está en aoe2replays.sitemaster.com.ar (`SITE_URL`) | SEO |
| Buscadores y medición | Alta en Google Search Console y Bing Webmaster Tools (por DNS) ([10](./done/10-seo-y-redes.md)). Las visitas ya se cuentan en `/stats`: después del deploy, confirmar que aparecen países ([DEPLOY](../docs/DEPLOY.md), "País de las visitas") ([41](./done/41-estadisticas-y-rendimiento.md)) | Saber qué trae visitas |
| Redes | Decidir si el proyecto tiene cuentas propias (X, Reddit, Discord) ([10](./done/10-seo-y-redes.md)) | |
| Entrar con Steam | Decidir si se suma: da un vínculo verificado con el jugador (una sola cuenta por perfil). Necesita una clave de Steam ([13](./done/13-cuentas.md)) | Insignia "verificado" |
| Parser upstream | Decidir si se proponen los parches de 68.9 a `mgz` (con tu cuenta) | |
| Video del overlay | Si se hace una versión en inglés del video de AoE2 Overlay, usarla en la interfaz en inglés | |
| Decisiones abiertas | Hosting definitivo ([DECISIONS](../docs/DECISIONS.md)). Ya decidido: expiración 30 días, tamaño 30 MB, sin publicidad, el nombre queda | |

## Automático (se puede avanzar sin vos)

### Motor del visor (estimaciones)
- [ ] **`object_totals`, lo que falta** ([32](./done/32-datos-sin-leer.md)): los nacimientos de a uno ya fechan los IDs. Queda usar los intervalos con dos o más, vincular edificios por su ID exacto y el oficio de los aldeanos (`type_sum`).
- [ ] **Posiciones**: `tools/measure` ya las compara con `position_sum`. Lo peor es pasado el minuto 40 (4,5 casillas típicas). Falta separar los proyectiles de la cantidad en las peleas ([28](./done/28-datos-exactos-del-juego.md), [32](./done/32-datos-sin-leer.md)).
- [ ] **Peleas**: responder al que pega desde lejos, juntarse antes de atacar; conversiones de monjes, Química y Balística, altura ([25](./done/25-bosques-flechas-y-soldados.md), [29](./done/29-peleas-y-bajas.md), [30](./done/30-unidades-encimadas.md)).
- [ ] **Onagros, lo que falta** ([40](./done/40-onagros-y-caminos-en-el-bosque.md)): reconocer a los que solo hacen clic en árboles (parecen aldeanos), y usar "atacar el suelo" para preferir asedio al vincular IDs (hoy solo descarta aldeanos).
- [ ] **Caza, lo que falta** ([39](./done/39-onagros-caza-y-granjas.md)): el jabalí que persigue al aldeano que lo atrae (hoy solo se mueve con los clics sobre él) y el daño que le hace.
- [ ] **IDs sin vincular**: soldados entrenados sin ID (Dekaryn: 43 de 107) y "sin tarea" alto en algunos momentos (francos a los 35 min: 38 de 89). Revisar `#planIds` ([19](./done/19-unidades-y-edificios-destruidos.md), [21](./done/21-recorridos-constructores-y-paneles.md)).
- [ ] Órdenes, lo que falta: `DE_107_B` sin identificar (3 casos). Formaciones (se juntan en la forma y caminan al paso del más lento), exploración automática, puertas trabadas y murallas encoladas ya están ([36](./done/36-gif-y-ordenes.md), [37](./done/37-formaciones-y-cargas.md), [38](./done/38-formaciones-colas-y-reliquias.md)).
- [ ] Colas con Shift: lo que se encola después de recolectar se descarta (recolectar no termina en el motor); después de pelear ya espera a que caiga el objetivo ([38](./done/38-formaciones-colas-y-reliquias.md)), y el primer byte de los 6 que saltea `mgz` en `MOVE` (vale 1 en pocos casos) está sin identificar. Una cola que el jugador corta con otra orden deja cimientos sin constructor, que se levantan solos como antes.
- [ ] Curación, lo que falta: el costo de reparar (cambia poco: el stock se corrige en cada `sync`). El monje ya camina hasta el herido ([35](./done/35-proyectiles-y-puntaje.md)).
- [ ] Recorridos, lo que falta: viajes a depositar que rodeen edificios, minas y arbustos como obstáculos, postes de las puertas en diagonal ([31](./done/31-edificios-y-resultados.md)).
- [ ] **Mapas de agua, lo que falta** ([34](./done/34-mapas-de-agua.md)): barcos que quedan con la vida casi vacía, posiciones pasado el minuto 40 (empeoraron con las peleas de barcos), daño alrededor de los barcos de demolición y petardos, velas animadas y aldeanos con caña de pescar.
- [ ] Ingresos que no se modelan: comercio y bonus de civilización, también los de las reliquias (se ven como `drift` positivo) ([23](./done/23-recursos-cancelaciones-y-exactitud.md)). Las reliquias en monasterios ya dan oro ([38](./done/38-formaciones-colas-y-reliquias.md)).
- [ ] Niebla: visión aliada solo con Cartografía en partidas sin equipo compartido, y lo explorado más fino ([24](./done/24-niebla-viajes-y-video.md)).
- [ ] Costo del motor: ya no congela la página y tarda la mitad, pero la partida más pesada (78 minutos, 8 jugadores) sigue llevando unos 12 s. Falta probarlo en un celular; lo que más pesa es la búsqueda de caminos ([33](./done/33-motor-rapido-y-ordenes.md)).

### Visores y análisis
- [ ] **Puntajes**: compararlos con los del juego en una partida real y ajustar (reliquias, exploración y lo que el juego suma aparte), y confirmar que la línea de equipo es el promedio ([18](./done/18-visores-de-partida.md), [35](./done/35-proyectiles-y-puntaje.md)).
- [ ] Más estadísticas por jugador: build orders y APM promedio (piden bajar y procesar sus replays) ([09](./done/09-partidas-online.md)).
- [ ] Páginas por mapa y por civilización (`/maps`, `/civs`), lo que falta: build orders comunes ([10](./done/10-seo-y-redes.md)).
- [ ] Probar el diálogo del GIF dentro de la web (se probó el codificador en Chrome, fuera de la web) ([36](./done/36-gif-y-ordenes.md)).
- [ ] Build order: íconos del juego en las insignias de recursos, y abrir la estrategia directo en la app de escritorio (`ageoverlay://`; necesita que el overlay guarde estrategias locales) ([27](./done/27-build-order-y-overlay.md)).

### Gráficos y sonido
- [ ] Partir las páginas `b-*-other` del atlas (muros, puertas y edificios únicos juntos, ~23 MB decodificadas en Alta) por tipo de edificio. Necesita otra corrida del extractor (~1,5 h) ([14](./done/14-calidad-grafica.md)).
- [ ] Granjas con el gráfico del juego (otro formato, no SLD) y sonidos del juego (bancos de Wwise): avanzar de edad, chat, construir ([08](./done/08-experiencia-de-juego.md)).
- [ ] Puertas abiertas y cerradas según las unidades que pasan: faltan los gráficos de las puertas abiertas, otra corrida del extractor ([08](./done/08-experiencia-de-juego.md), [38](./done/38-formaciones-colas-y-reliquias.md)).
- [ ] Rehacer las capturas (`public/images/visor`, `og.jpg`, `docs/screenshots`) con la orientación nueva, y dejar el grabador del video demo en `tools/` ([15](./done/15-orientacion-chat-y-herramientas.md), [16](./done/16-animales-ids-y-video.md)).
- [ ] Revisar el peso de la portada y las capturas en celular ([14](./done/14-calidad-grafica.md)).

### Web e infraestructura
- [ ] Con la clave de Resend: recuperar la contraseña (enlace de un solo uso, misma respuesta exista o no el email), verificar el email al registrarse y actualizar `/privacy`, LEGAL, DEPLOY y las variables ([13](./done/13-cuentas.md)).
- [ ] Con las claves de Turnstile: CAPTCHA en la subida anónima y en "Ver partida", con su permiso en la CSP ([11](./done/11-apertura-publica.md)).
- [ ] Repetir la revisión de seguridad de la fase 11 cada vez que entre una función que recibe datos de afuera ([11](./done/11-apertura-publica.md), [13](./done/13-cuentas.md)).
- [ ] Core Web Vitals: medir con Lighthouse en el CI ([10](./done/10-seo-y-redes.md)).
- [ ] `hreflang` y direcciones por idioma, si los buscadores lo necesitan ([10](./done/10-seo-y-redes.md)).
- [ ] Caché y límites compartidos (Postgres o Redis) si hay más de una instancia de la web; cola de parseo y descargas si se vuelve lento ([09](./done/09-partidas-online.md), [11](./done/11-apertura-publica.md)).
- [ ] Más adelante: TypeScript 7 y Node 24 LTS; si se adopta el React Compiler, prender sus reglas de lint ([12](./done/12-next-16.md)).
- [ ] Sacar el `override` de `effect` cuando Prisma suba su versión (revisado el 09/12/2026: Prisma 7.10.1 sigue con `effect` 3.20.0; la 8.0.0-rc.42 ya no lo usa, así que se va con la 8) ([11](./done/11-apertura-publica.md)).

### Parser
- [ ] Probar contra la primera versión del juego con un save distinto de 68.9 (hoy se parsea y se marca `untested_version`).
