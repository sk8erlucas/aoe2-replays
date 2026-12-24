# AGENTS.md

Guía para agentes de código (Claude Code, Codex, Copilot, etc.) que trabajan en este repo. Las personas también pueden leerla: resume cómo está armado el proyecto y qué reglas no se rompen.

## Qué es
AoE2 Replays: subís un replay de Age of Empires II: DE (`.aoe2record`), se convierte a JSON y se reproduce en un mapa en el navegador. Proyecto de fans, open source (MIT), no afiliado a Microsoft.

Contexto y decisiones: [`docs/CONTEXT.md`](docs/CONTEXT.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Tareas: [`tasks/`](tasks/), empezando por [`tasks/PENDIENTES.md`](tasks/PENDIENTES.md). Los planes terminados van a [`tasks/done/`](tasks/done/) (por ejemplo `tasks/done/00-preparacion.md`) y no se tocan más; lo que surja después va a un plan nuevo o a `PENDIENTES.md`. Lo hecho en cada sesión va a [`tasks/done/HISTORIAL.md`](tasks/done/HISTORIAL.md).

## Estructura (monorepo)
| Carpeta | Qué es | Stack |
|---|---|---|
| `services/parser` | `.aoe2record` → JSON. CLI y API HTTP sin estado | Python 3.11+, FastAPI, `mgz` |
| `apps/web` | Web: portada, subida (`/r/<id>`), búsqueda de jugadores (`/p/<id>`), partidas online (`/m/<id>-<mapa>-<equipos>`), visor para insertar en otros sitios (`/embed/m/<id>`), guías (`/guides`), partidas guardadas por mapa y civilización (`/maps`, `/civs`), estadísticas públicas (`/stats`), visor y análisis | Next.js 16 (App Router), TypeScript, Prisma 8, Postgres |
| `packages/viewer` | Motor de reproducción y análisis (sin DOM) y render en canvas | JavaScript ESM + `index.d.ts` |
| `packages/shared` | Tipos TypeScript del contrato JSON del parser | Solo tipos |
| `apps/viewer` | Prototipo estático del visor para depurar, sin build | HTML + JS |
| `tools/sprites` | Extrae los gráficos del juego a atlas WebP + `manifest.json` (`apps/web/public/sprites`); requiere el juego instalado | Python, numpy, Pillow, genieutils-py |
| `tools/music` | Saca la música y los sonidos del juego (`apps/web/public/music` y `sounds`); requiere el juego instalado, y para los sonidos, vgmstream | Python, ffmpeg |
| `tools/measure` | Mide el motor del visor contra lo que contó el juego: objetos, bajas y posiciones (`objects.mjs`) y recursos (`stock.mjs`); correrlos antes y después de tocar el motor | Node |
| `tools/worldmap` | Dibuja el mapa de `/stats` (`apps/web/public/images/world.svg`) con datos de Natural Earth | Node, sin dependencias |
| `fixtures` | Replays de prueba, **fuera de git** | |

Flujos:
- Subida: navegador → `POST /api/replays` (web) → `POST /parse` (parser) → la web guarda el JSON comprimido con gzip en Postgres (tabla `replays`, privado) → `/r/<id>` lo reproduce.
- Partida online: `/p/<profileId>` lista partidas (aoe2companion, con caché) → `POST /api/matches/<matchId>` descarga el ZIP de Microsoft, lo parsea y lo guarda una vez (tabla `matches`, público) → `/m/<matchId>` lo reproduce.
- Cuentas (opcionales): `/register` y `/login` → sesión en Postgres con cookie `httpOnly` (`src/lib/auth.ts`). `/account` vincula el jugador y los seguidos. La campanita (`GET /api/notifications`) busca partidas nuevas mientras el usuario está en la web, no en segundo plano.
- Estadísticas: cada página avisa su sección y cada partida online que se abre avisa que se vio (`POST /api/visits`; los replays subidos se cuentan al entregar sus datos, después del control de acceso) → `src/lib/visits.ts` suma uno a los totales del día (tabla `daily_stats`) → `/stats` los muestra.

## Comandos
```sh
# Parser (desde services/parser)
python -m venv .venv && .venv/Scripts/python -m pip install -e ".[dev]"   # Linux/macOS: .venv/bin/python
.venv/Scripts/python -m pytest
.venv/Scripts/python -m ruff check . && .venv/Scripts/python -m ruff format --check .   # lint y formato
.venv/Scripts/python -m uvicorn aoe2_parser.api:app --port 8000
.venv/Scripts/python -m aoe2_parser ../../fixtures/<replay>.aoe2record -o out.json --pretty

# DB local (desde la raíz)
docker compose -f docker-compose.dev.yml up -d      # Postgres en localhost:5433

# Web y paquetes (desde la raíz)
npm install                       # también corre `prisma contract emit` (Node 22.18 o más nuevo)
cp apps/web/.env.example apps/web/.env.local
npm run db:migrate -w apps/web    # aplica las migraciones a la DB local
npm run dev:web                   # http://localhost:3000
npm test                          # tests del motor del visor y de la web (node --test)
npm run lint -w apps/web && npm run typecheck -w apps/web
npm run build -w apps/web
# API contra el build y una base real, que se vacía (por eso tiene que terminar en _test; se crea sola)
TEST_DATABASE_URL=postgresql://aoe2:aoe2@localhost:5433/aoe2replays_test npm run test:api -w apps/web
# Velocidad y accesibilidad en celular, contra el build (lo corre el CI; límites en apps/web/lighthouserc.json). Desde apps/web:
DATABASE_URL=postgresql://aoe2:aoe2@localhost:5433/aoe2replays_test npx -y @lhci/cli@0.17.0 autorun
```
Antes de dar algo por terminado: tests y `ruff` del parser, `npm test`, lint, typecheck, build de la web y, si se tocó la API, los permisos o los encabezados, `test:api` (`apps/web/test-api`, con un parser falso y sin salida a internet). El CI (`.github/workflows/ci.yml`) corre lo mismo y además construye las imágenes de Docker.

## Reglas
**Contrato JSON.** El JSON del parser es la interfaz entre servicios. Si cambia:
1. Actualizar `services/parser/README.md` (fuente de verdad), `packages/shared/src/index.d.ts` y los tests.
2. Un cambio incompatible sube `SCHEMA_VERSION` en `services/parser/src/aoe2_parser/parse.py`. Los replays guardados tienen su `schema_version` en la DB: la web tiene que seguir pudiendo mostrarlos o migrarlos.

**Link a AoE2 Overlay.** La exportación del build order (`apps/web/src/lib/overlayStrategy.ts`) arma `<overlay>/estrategias/importar#bo=1.<payload>`, que lee el repo hermano (`aoe2-overlay`, `apps/web/src/lib/transfer.ts`). Es un contrato entre los dos: un cambio incompatible sube el `1` y se hace en ambos (ver `tasks/done/27-build-order-y-overlay.md`).

**Parser.** `services/parser/src/aoe2_parser/vendor/mgz_header.py` es una copia parcheada de `mgz` (MIT): marcar cada cambio con `aoe2-replays patch`, y no tocar `LICENSE.mgz`. Las versiones nuevas del juego se soportan agregando parches con condición `if save >= X`, sin romper las anteriores.

**Legal y assets.**
- El arte y los gráficos del juego se usan bajo las Game Content Usage Rules de Microsoft (ver `docs/LEGAL.md`): solo arte oficial, cada archivo registrado en `apps/web/public/images/CREDITS.md`, y el aviso de las reglas siempre visible en el pie de la web.
- `aocref` (aoc-reference-data) no tiene licencia publicada: usarlo solo como dependencia instalada, nunca copiar sus datos al repo.
- No poner "Age of Empires" como marca principal; mantener el aviso de "no afiliado".

**Privacidad.**
- No commitear replays (`fixtures/*.aoe2record` está en `.gitignore`): tienen nombres y perfiles de jugadores.
- Los replays se guardan privados por defecto. Un replay privado responde 404 igual que uno inexistente.
- No se guarda el `.aoe2record`, solo el JSON. No se guardan IPs en claro: se usa un HMAC con `IP_HASH_SECRET`.
- El token de gestión se guarda solo como hash SHA-256; el enlace de gestión lo lleva en el fragmento (`#k=`) para que no llegue al servidor ni a los logs.
- Texto que viene del replay (nombres, chat) se muestra siempre como texto. El chat del replay incluye avisos del juego (`<player_id,N,0> advanced to the Feudal Age.`, en el idioma de quien grabó): `notices.js` los separa del chat y los usa como hora exacta de llegada a cada edad: nada de `innerHTML` ni `dangerouslySetInnerHTML`.
- Estadísticas (`/stats`, públicas): solo totales por día. Nada que permita volver a una persona: ni direcciones de páginas (solo la sección), ni qué replay subido se miró, ni países con pocos visitantes (`MIN_COUNTRY`, `MIN_COUNTRY_DAY`). La clave de las marcas para no contar dos veces (`visit_marks`) vive solo en memoria: no guardarla en la base, que tiene backups. Las marcas se borran al terminar el día. Si se cuenta algo nuevo, actualizar `/privacy` y "Cómo contamos" en `/stats`.
- Cuentas: contraseñas solo con scrypt (`src/lib/password.ts`) y token de sesión guardado solo como hash. El email y el jugador vinculado (sin verificar) no se muestran en páginas públicas. Toda ruta que cambia datos de una cuenta empieza con `rejectCrossSite` y filtra por el `userId` de la sesión. Si se guarda algo nuevo del usuario, actualizar `/privacy` y el borrado de cuenta.

**Visor insertado.** `/embed/` es lo único que otros sitios pueden poner en un `<iframe>` (`next.config.ts`). Ahí no van acciones de cuenta, replays subidos ni descargas de Microsoft: solo partidas online ya guardadas. El aviso legal va siempre visible.

**Base de datos.** Prisma 8: el esquema está en `apps/web/prisma/schema.prisma` y las consultas van por `db().orm.public.<Modelo>` (`src/lib/db.ts`); el SQL a mano, por `sql()` con parámetros `$1`. Cambios de esquema solo con migraciones: editar el esquema, `npm run db:plan -w apps/web -- --name <cambio>` (crea la carpeta en `apps/web/migrations/app`, commiteada) y `npm run db:migrate -w apps/web` para aplicarla. Lo que Prisma no sabe expresar (triggers, funciones) va como `rawSql` dentro del `migration.ts`. En producción se aplican solas con el servicio `migrate` del compose (`scripts/migrate.mjs`). El contrato generado (`apps/web/src/generated`) no se commitea. Los errores del servidor se registran con `logError` (`src/lib/log.ts`), que saca los valores que Postgres pone en `detail`.

**Next.js 16.** Cambió bastante respecto de versiones anteriores (Turbopack por defecto, `proxy` en vez de `middleware`, sin `next lint`): ante la duda, leer la guía que viene instalada en `node_modules/next/dist/docs/`. Las reglas de `react-hooks` para el React Compiler están apagadas en `eslint.config.mjs` (no lo usamos; ver `tasks/done/12-next-16.md`).

**Visor y análisis.** `packages/viewer/src/engine.js` y `analysis.js` no pueden tocar el DOM (se testean en Node). En una página, el motor se arma con `Replay.build` (en tandas, sin congelarla); `new Replay` es para tests y herramientas. Todo campo nuevo de `Unit` se declara en su constructor: agregarlos después hace mucho más lento al motor. Todo lo visual va en `render.js` (proyección isométrica 2:1: `u = x - y`, `v = (x + y) / 2 - z`; cámara con seguimiento y minimapa). En el juego (0, 0) es la esquina izquierda del mapa: el visor le pasa al motor el replay girado con `toGameOrientation` (`orientation.js`) para que se vea igual que en el juego; el análisis y el contexto para IA usan las coordenadas originales, y los números estimados (velocidades, tiempos) en `palette.js`. Los sprites y las texturas de terreno del juego vienen de `apps/web/public/sprites` (generados por `tools/sprites`) y los cargan `sprites.js` y `terrain.js`; cada `#sprite*` del render devuelve `false` si no hay sprite y entonces se dibuja la forma propia. El relieve sale de `relief.js` (como en el juego: cada esquina toma la altura mayor de los tiles que la tocan y cada tile son dos triángulos; de la pantalla al suelo, `toGround`), los bordes entre terrenos, de `blend.js` (prioridad y hojas de mezcla del juego), y el fuego, el humo y el polvo, de las partículas del juego (`fx` en el manifiesto) o, si faltan, de `effects.js`: dependen solo del tiempo de juego y una semilla, para que pausar, saltar y exportar den lo mismo. Los sprites se tiñen con `SPRITE_COLORS` (los colores del juego); la interfaz y el minimapa usan `PLAYER_COLORS`. Los sonidos salen de `sounds.js` (qué suena, cuándo y quién lo oye: todos, donde se mira o solo el jugador elegido) y los reproduce `apps/web/src/lib/gameSounds.ts` con los del juego (`apps/web/public/sounds`, de `tools/music/sounds.py`); la música y los sonidos vienen prendidos y arrancan con el primer clic o tecla, porque el navegador no deja antes. Siempre hay un jugador elegido en la lista (de entrada, el dueño de la partida): suyos son la barra de recursos de arriba, las investigaciones, los sonidos propios y la cámara cuando lo sigue. La interfaz del visor usa los gráficos de interfaz del juego (`public/sprites/ui`, de `tools/sprites/ui.py`): los controles van abajo con el minimapa en su marco, y el puntaje y los paneles, sobre el minimapa. Las unidades encimadas se separan solo al dibujar (`spread.js`): `stateAt` y las mediciones usan la posición del motor. El replay guarda solo comandos, así que todo lo que el motor infiere es aproximado: documentarlo cuando se agregue algo.

## Estilo
- Interfaz: seguir [`docs/DESIGN.md`](docs/DESIGN.md) (tokens en `apps/web/src/app/globals.css`). El color de jugador va en una muestra al lado del nombre, nunca como color de texto.
- Código, identificadores y comentarios en inglés. Documentación interna en español rioplatense; README público en inglés con versión en español (`README.es.md`).
- **Interfaz bilingüe (español e inglés)**: todo texto visible va en `apps/web/src/i18n/messages.ts`, en los dos idiomas (el tipo `Messages` obliga a que tengan las mismas claves). Nada de texto suelto en los componentes. El idioma sale de la cookie `lang` o del navegador; la API devuelve códigos de error y la interfaz los traduce.
- Comentarios solo donde el porqué no es obvio. Seguir el estilo del archivo que se toca.
- Python: comillas simples, módulos chicos, errores con `ReplayError` y un `code` estable.
- TypeScript: estricto, sin `any`; componentes cliente solo donde hace falta (`"use client"`).
- Dependencias con versión exacta o acotada; registrar las nuevas en `docs/LEGAL.md` si cambian algo de licencias.

## Despliegue
Dokploy, con `docker-compose.yml` en la raíz: servicios `parser`, `migrate` y `web`. Pasos y variables en [`docs/DEPLOY.md`](docs/DEPLOY.md).
