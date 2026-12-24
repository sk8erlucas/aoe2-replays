# Pendientes

Todo lo que falta, en un solo lugar: lo que necesita una decisión o acción tuya y lo que se puede avanzar sin vos. Lo ya hecho está en [`done/HISTORIAL.md`](./done/HISTORIAL.md). Los números enlazan al plan de [`done/`](./done/) con el detalle. La revisión del 17/12 está en [43](./done/43-revision-de-pendientes.md) y los avances siguientes, en [44](./done/44-aperturas-y-visor.md) [45](./done/45-cuerpos-en-el-medidor.md), [46](./done/46-devolucion-del-coach.md), [47](./done/47-visor-movil-y-sobrevivientes.md) [48](./done/48-fidelidad-visual.md) [52](./done/52-fidelidad-del-juego.md), [54](./done/54-asedio.md) y [55](./done/55-repaso-de-pendientes.md).

## Manual (necesita tu decisión o acción)
| Tema | Qué hace falta | Bloquea |
|---|---|---|
| CAPTCHA | Crear claves de Cloudflare Turnstile (sitio + secreto) | Protección de subidas anónimas |
| Correo (Resend) | Crear la cuenta, verificar el dominio y generar `RESEND_API_KEY` | Recuperar la contraseña y verificar emails ([13](./done/13-cuentas.md)) |
| Backups | Crear un bucket S3 privado y activar los backups de la base en Dokploy ([DEPLOY](../docs/DEPLOY.md#backups)) | Perder replays subidos si falla el servidor |
| GitHub | Protección de `main` (pull request y CI obligatorios), secret scanning y push protection (apagados al 06/12/2026), reporte privado de vulnerabilidades y Dependabot alerts (Settings → Advanced Security), etiquetas `good first issue` con algunos issues de esta lista, imagen de vista previa (Settings → Social preview) y primer Release (`v0.1.0`) ([11](./done/11-apertura-publica.md)) | Colaboradores |
| Servidor | Monitoreo y alertas (caída, errores 5xx, disco y memoria), tamaño máximo de petición en Traefik para subidas sin `Content-Length`, que `IP_HASH_SECRET` no sea el de ejemplo y que los logs de acceso de Traefik no guarden IPs ([11](./done/11-apertura-publica.md)) | |
| Ilustraciones | Decidir si se encargan o se hacen propias (estilo grabado, ver [DESIGN](../docs/DESIGN.md)). El logo ya está | Portada final |
| Replays de prueba | El del reporte de "aldeanos a oro" ([15](./done/15-orientacion-chat-y-herramientas.md#aldeanos-a-oro)) | Reproducir ese reporte; 66.3 y 66.6 ya se probaron ([44](./done/44-aperturas-y-visor.md)) |
| Comparar con el juego | Un video corto del juego reproduciendo una partida de `fixtures/` (o capturas con el minuto a la vista) y la lista de detalles que se ven distintos | Ajustar lo que los números no muestran: recorridos, peleas, animaciones |
| Docker local | Las tres imágenes se construyeron en el sandbox con Buildx ([43](./done/43-revision-de-pendientes.md)). En la máquina original quedan los certificados SSL del antivirus o proxy; Postgres local sí funciona | Probar las imágenes antes del deploy |
| Issue [#81](https://github.com/sk8erlucas/aoe2-replays/issues/81) | Contestar qué se arregló ([46](./done/46-devolucion-del-coach.md)) y si aceptás la invitación a su repo privado | |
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
- [ ] **Posiciones y cantidad**: `tools/measure` ya cuenta los cuerpos y escombros que el juego suma, y pasado el minuto 40 el faltante bajó de entre 39 y 113 objetos a entre 3 y 28 ([45](./done/45-cuerpos-en-el-medidor.md)). Lo que queda: los aldeanos que el motor descarta y sí existieron (conservarlos mejoró la cantidad y empeoró la posición: hay que saber dónde estaban, con el oficio de `type_sum`) y objetos sin identificar, además de los proyectiles ([28](./done/28-datos-exactos-del-juego.md), [32](./done/32-datos-sin-leer.md), [42](./done/42-economia-y-peleas.md)).
- [ ] **Peleas, lo que falta** ([42](./done/42-economia-y-peleas.md)): Balística (la primera versión medía peor), bonus de altura de algunas civilizaciones y unidades convertidas que el dueño nuevo nunca usa.
- [ ] **Asedio, lo que falta** ([54](./done/54-asedio.md)): confirmar con el juego la mitad de daño de la saeta y el armado del trabuquete (11,1 s; el `.dat` no lo trae, [55](./done/55-repaso-de-pendientes.md)) y su animación. Las piedras por tiro ya salen de los datos del juego. Castillos, torres y muelles tienen alcance mínimo en `game-data.json`, sin usar: hace falta aplicar Aspilleras.
- [ ] **Onagros, lo que falta** ([40](./done/40-onagros-y-caminos-en-el-bosque.md)): reconocer a los que solo hacen clic en árboles (parecen aldeanos) y usar "atacar el suelo" para preferir asedio al vincular IDs. Las dos heurísticas probadas en [43](./done/43-revision-de-pendientes.md) empeoraron distintas métricas y no se incorporaron.
- [ ] **Caza, lo que falta** ([39](./done/39-onagros-caza-y-granjas.md), [42](./done/42-economia-y-peleas.md)): el daño que el jabalí le hace al aldeano que lo atrae. Probado en [55](./done/55-repaso-de-pendientes.md) con el ataque del juego (ya en `game-data.json`): empeora las bajas a tiempo porque el jabalí queda pegado al aldeano 18 s en promedio (los demás cazadores llegan tarde) y el atrayente herido pasa a ser candidato a las bajas que faltan. Primero, que los cazadores lleguen a tiempo.
- [ ] **"Sin tarea" alto** en algunos momentos (francos a los 35 min: 38 de 89) ([21](./done/21-recorridos-constructores-y-paneles.md)). La causa más grande (punto de reunión sobre un recurso agotado) ya está resuelta ([53](./done/53-recoleccion-por-distancia-y-celular.md)). Siguen entre 3 y 25 % según el momento y la partida; ahora la causa más común son aldeanos que terminan una obra; `type_sum` no alcanza para saber qué hicieron ([54](./done/54-asedio.md)). Los soldados sin ID no tienen arreglo: ninguna orden los nombra ([42](./done/42-economia-y-peleas.md)).
- [ ] Órdenes, lo que falta: `DE_107_B` sin identificar (3 casos). Formaciones (se juntan en la forma y caminan al paso del más lento), exploración automática, puertas trabadas y murallas encoladas ya están ([36](./done/36-gif-y-ordenes.md), [37](./done/37-formaciones-y-cargas.md), [38](./done/38-formaciones-colas-y-reliquias.md)).
- [ ] Colas con Shift: lo que se encola después de recolectar se descarta (recolectar no termina en el motor); después de pelear ya espera a que caiga el objetivo ([38](./done/38-formaciones-colas-y-reliquias.md)), y el primer byte de los 6 que saltea `mgz` en `MOVE` (vale 1 en pocos casos) está sin identificar. Una cola que el jugador corta con otra orden deja cimientos sin constructor, que se levantan solos como antes.
- [ ] Curación, lo que falta: el costo de reparar (cambia poco: el stock se corrige en cada `sync`; falta confirmar cuánto cobra el juego). El monje ya camina hasta el herido ([35](./done/35-proyectiles-y-puntaje.md)).
- [ ] Recorridos, lo que falta: postes de las puertas en diagonal ([31](./done/31-edificios-y-resultados.md)). Minas y arbustos como obstáculo se probó y empeoró las bajas a tiempo sin mejorar la posición ([55](./done/55-repaso-de-pendientes.md)).
- [ ] **Mapas de agua, lo que falta** ([34](./done/34-mapas-de-agua.md)): barcos que quedan con la vida casi vacía, posiciones pasado el minuto 40 (empeoraron con las peleas de barcos), velas animadas y aldeanos con caña de pescar. El daño de área al detonar ya se estima ([44](./done/44-aperturas-y-visor.md)).
- [ ] **Reparto por recurso**: comparado con CaptureAge en 10 momentos, un 30 % del stock estaba en el recurso equivocado (issue #81; el total es exacto). Lo juntado ya depende de la distancia al depósito ([53](./done/53-recoleccion-por-distancia-y-celular.md)): bajó el sesgo, pero no el error medio del stock. Falta volver a comparar con CaptureAge.
- [ ] Ingresos que no se modelan: la comida de las reliquias de los borgoñones ([42](./done/42-economia-y-peleas.md)): las fuentes dan 20 o 30 por minuto, hace falta otra partida para medirlo ([54](./done/54-asedio.md)). Los bonus iniciales de chinos, mayas, hunos y lituanos ya están, pero falta una partida real de cada uno para confirmarlos ([49](./done/49-reliquias-comercio-y-minimapa.md)).
- [ ] Costo del motor: ya no congela la página y tarda la mitad, pero la partida más pesada (78 minutos, 8 jugadores) sigue llevando unos 12 s. La asociación de IDs ahora necesita menos memoria ([44](./done/44-aperturas-y-visor.md)). Falta probarlo en un celular; lo que más pesa es la búsqueda de caminos ([33](./done/33-motor-rapido-y-ordenes.md)).

### Visores y análisis
- [ ] **Puntajes**: compararlos con los del juego en una partida real y ajustar (reliquias, exploración y lo que el juego suma aparte), y compararlos con el promedio del equipo que muestra el juego (el visor ya promedia y redondea, cubierto por tests) ([18](./done/18-visores-de-partida.md), [35](./done/35-proyectiles-y-puntaje.md)).
- [ ] Barra del visor nueva ([47](./done/47-visor-movil-y-sobrevivientes.md)): probarla en un celular real (táctil, Safari). Emulado ya entra en pantalla, parado y acostado ([53](./done/53-recoleccion-por-distancia-y-celular.md)).
- [ ] Build order: abrir la estrategia directo en la app de escritorio (`ageoverlay://`; necesita que el overlay guarde estrategias locales) ([27](./done/27-build-order-y-overlay.md)).

### Gráficos y sonido
- [ ] Unidades separadas al dibujar ([50](./done/50-unidades-separadas.md)): ver con un video del juego cuánto se separa un grupo quieto, y si conviene pasarlo al motor.
- [ ] Comparar con el juego los números estimados: cuánto tarda en caer un árbol (5 s, [48](./done/48-fidelidad-visual.md)) y a qué distancia se abre una puerta (1 casilla, [51](./done/51-graficos-del-juego.md)).
- [ ] **Fidelidad, lo que falta** ([52](./done/52-fidelidad-del-juego.md)): animación de las unidades quietas (unos 30 MB más de atlas o más), derrumbe animado de los edificios (3,4 GB en el juego: hay que elegir), velas animadas, y comparar con una captura del juego el teñido de los colores de jugador, el movimiento del agua y la luz de las lomas, que son estimados.
- [ ] Bordes de las granjas mezclados con el terreno de al lado y sonidos del juego (bancos de Wwise): avanzar de edad, chat, construir ([08](./done/08-experiencia-de-juego.md)).

### Web e infraestructura
- [ ] Con la clave de Resend: recuperar la contraseña (enlace de un solo uso, misma respuesta exista o no el email), verificar el email al registrarse y actualizar `/privacy`, LEGAL, DEPLOY y las variables ([13](./done/13-cuentas.md)).
- [ ] Con las claves de Turnstile: CAPTCHA en la subida anónima y en "Ver partida", con su permiso en la CSP ([11](./done/11-apertura-publica.md)).
- [ ] Repetir la revisión de seguridad de la fase 11 al agregar funciones que reciben datos de afuera; es un control continuo ([11](./done/11-apertura-publica.md), [13](./done/13-cuentas.md)).
- [ ] `hreflang` y direcciones por idioma, si los buscadores lo necesitan ([10](./done/10-seo-y-redes.md)).
- [ ] Caché y límites compartidos (Postgres o Redis) si hay más de una instancia de la web; cola de parseo y descargas si se vuelve lento ([09](./done/09-partidas-online.md), [11](./done/11-apertura-publica.md)).
- [ ] Más adelante: TypeScript 7 y Node 24 LTS; si se adopta el React Compiler, prender sus reglas de lint ([12](./done/12-next-16.md)).
- [ ] **Más sonidos** ([57](./done/57-sonidos-del-juego.md)): ambiente por terreno (los eventos `forest`, `plains`, `Ocean`, `jungle`... están en los bancos, con muchas variantes cortas que habría que encadenar), los aldeanos trabajando (el sonido de su gráfico de trabajo) y victoria y derrota para el jugador elegido (el replay no dice quién ganó; las partidas online sí, por aoe2companion).
- [ ] `tar` 7.5.24 (vulnerabilidad alta) llega con la CLI de Prisma 8 (`@vercel/nft` → `@mapbox/node-pre-gyp`, que pide `^7.4.0`; el arreglo está en la 8.2). Solo desarrollo y en una parte de la CLI que no usamos (desplegar a Prisma Compute); el CI pasa. Sacarlo cuando Prisma actualice la dependencia ([56](./done/56-prisma-8.md)).

### Parser
- [ ] Probar contra la primera versión nueva del juego con un save mayor a 68.9 (hoy se parsea y se marca `untested_version`).
