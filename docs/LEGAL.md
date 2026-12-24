# Legal y marcas (a verificar)

Nada de esto fue verificado con un abogado ni con la fuente oficial. Son puntos a revisar antes de lanzar.

- **Nombre**: usar "AoE2" como descriptor, no como marca principal. Aviso de "no afiliado a Microsoft" en README y en la web.
- **Reglas de contenido de fans de Microsoft**: leerlas antes de lanzar. Hay que comprobar si permiten publicidad o cualquier monetización.
- **Publicidad**: la decisión actual es financiar con anuncios. Es el punto legal más delicado; resolverlo antes de activar anuncios.
- **Assets del juego (decidido, 27/10/2026)**: se usan gráficos y arte de Age of Empires II bajo las [Game Content Usage Rules](https://www.xbox.com/en-US/developers/rules) de Microsoft. Condiciones que hay que cumplir:
  - Aviso visible con link a las reglas (está en el pie de la web y en el README).
  - Uso no comercial. **Pendiente**: las reglas hablan de monetización en YouTube/Twitch; para publicidad en un sitio propio no está claro. Resolverlo (o consultar a Microsoft) antes de activar anuncios.
  - Las reglas piden que el nombre del juego no esté en el título del proyecto: **"AoE2 Replays" lo incluye**. Evaluar un nombre propio antes del lanzamiento público.
  - Solo arte oficial de Microsoft/World's Edge. Las obras de artistas de la comunidad (aunque estén en el sitio oficial) tienen su propio autor y no se usan sin su permiso.
  - El arte no queda bajo MIT: cada archivo se registra en `apps/web/public/images/CREDITS.md`.
  - Sprites del juego para el visor (fase 8): misma base legal; definir si se extraen y sirven desde el proyecto o se leen de la instalación del usuario (más liviano para el servidor y para el repo).
  - Música del juego (12/11/2026): seis pistas de la banda sonora en `apps/web/public/music` (botón "Música" del visor y videos demo), misma base legal y registradas en `CREDITS.md`. Se sacan con `tools/music` (código propio, sin dependencias).
  - Sonidos del juego (24/12/2026): avisos, voces, golpes y derrumbes en `apps/web/public/sounds` (botón "Sonidos" del visor), misma base legal y registrados en `CREDITS.md`. Los saca `tools/music/sounds.py`, que usa [vgmstream](https://github.com/vgmstream/vgmstream) (ISC) para decodificar el audio de Wwise: es una herramienta de desarrollo que se baja aparte, no se incluye en el repo, la web ni las imágenes de Docker.
  - La estética de la web (pergamino) usa texturas propias y fuentes con licencia libre (Cinzel y Montserrat, SIL OFL), guardadas en `apps/web/src/fonts` junto con su licencia (`OFL-*.txt`), como permite la OFL. La imagen de referencia de diseño es de terceros y no se publica.
- **APIs de partidas online** (`tasks/done/09-partidas-online.md`): se usan aoe2companion (búsqueda, perfiles, partidas; uso aprobado) y el servicio de descarga de replays de Microsoft (`api.ageofempires.com`). Se atribuyen las fuentes en la web, se cachean las respuestas y se limitan los pedidos por IP. Ninguna está documentada como API estable: pueden cambiar.
- **Imágenes de vista previa** (`opengraph-image.tsx`, `next/og`): la fuente incluida es Noto Sans latina (OFL, viene con Next). Para letras que no tiene (chino, coreano...), `@vercel/og` las pide a Google Fonts desde el servidor: solo viajan esos caracteres (nombres de jugadores, que son públicos). Está en `/privacy`.
- **Datos de perfiles públicos**: nombres, país, ELO y partidas son públicos en el juego, pero siguen siendo datos personales. Mostrar solo lo necesario, permitir pedir que se oculte un perfil (por un issue; se agrega a `HIDDEN_PROFILES`, ver `docs/DEPLOY.md`) y no indexar más de lo que ya es público.
- **Herramienta de sprites** (`tools/sprites`): usa genieutils-py (LGPL-3.0) para leer el archivo de datos del juego. Es una herramienta de desarrollo: no se incluye en la web ni en las imágenes de Docker. Los atlas que genera son arte de Microsoft (Game Content Usage Rules).
- **Licencias de dependencias**: `mgz` (MIT, se copió y parcheó `fast/header.py` conservando su aviso), `aoe2rec` (MIT, descartado). `mediabunny` (MPL-2.0, exportar a video en `packages/viewer/src/video.js`): se usa sin modificar, como dependencia de npm; la MPL solo obliga a publicar los cambios que se hagan a sus propios archivos, no al resto del código. Registrar cada dependencia que se agregue.
  - **Revisión completa (25/11/2026)**, con `package-lock.json` (dependencias de producción, también las indirectas) y los metadatos del entorno del parser. Casi todo es MIT, Apache-2.0, ISC o BSD. Lo que pide algo más:
    - `sharp` y sus binarios `@img/sharp-libvips-*` (LGPL-3.0, los trae Next para optimizar imágenes): biblioteca sin modificar, enlazada dinámicamente y con su licencia dentro del paquete, como permite la LGPL.
    - `caniuse-lite` (CC-BY-4.0, datos de navegadores que usa Next al compilar): la atribución va en el propio paquete.
    - `mediabunny` (MPL-2.0, ver arriba) y `certifi` (MPL-2.0, certificados raíz que trae `httpx`, solo en desarrollo): sin modificar.
    - `typing_extensions` (PSF-2.0): permisiva.
    - `aocref`: sin licencia publicada (ver abajo).
  - **Prisma 8 (24/12/2026)**: `prisma` y los paquetes `@prisma/orm-*` son Apache-2.0, como Prisma 7; `pg` es MIT. Prisma manda telemetría anónima de su CLI: se apaga con `DO_NOT_TRACK=1` en el Dockerfile, el CI y `scripts/migrate.mjs`.
- **Mapa de `/stats`** (`apps/web/public/images/world.svg`): formas de los países de [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), de dominio público. Lo genera `tools/worldmap`. Las fronteras son las que trae Natural Earth (control de hecho), no una postura del proyecto.
- **Videos exportados**: se generan en el navegador de cada usuario con los gráficos del juego, igual que el visor (Game Content Usage Rules). La marca de agua con la dirección del sitio viene activada; no se suben a ningún lado.
- **`aocref` / aoc-reference-data**: el repo no publica licencia. Se usa solo como dependencia instalada (la trae `mgz`) para poner nombres al parsear; sus datos no se copian al repo. Los colores del visor son propios. Si hace falta incluir datos de referencia en el repo, pedir permiso o una licencia a SiegeEngineers.
