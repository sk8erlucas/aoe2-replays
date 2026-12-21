# parser

Convierte un `.aoe2record` (AoE2: DE) en el JSON normalizado que consume el visor.

## Uso

```sh
python -m venv .venv
.venv/Scripts/python -m pip install -e ".[dev]"   # en Linux/macOS: .venv/bin/python
.venv/Scripts/python -m aoe2_parser ../../fixtures/AgeIIDE_Replay_516585531.aoe2record -o out.json --pretty
.venv/Scripts/python -m pytest
```

Desde código: `aoe2_parser.parse_replay(data: bytes) -> dict`. Lanza `UnsupportedVersion` o `CorruptReplay` (ambas `ReplayError`, con un `code` estable). Si no alcanza la memoria sale `MemoryError` tal cual, no un `ReplayError`: el archivo puede estar bien. La CLI muestra los dos como `error [code]: mensaje` y termina con 1. `parse_replay_json(data)` devuelve el JSON ya serializado y además rechaza `NaN` e `Infinity`; es lo que usa la API.

Errores de `POST /parse`, siempre como `{ "error": { "code", "message" } }`: 400 y 422 (archivo inválido, o `memory_limit`: leerlo pasa el tope de memoria del worker, `PARSER_WORKER_MEMORY_MB`), 413 (`too_large`), 500 (`parser_error`), 503 (`parser_unavailable`: murió un worker y el pool se reinició, se puede reintentar) y 504 (`timeout`).

Límites contra archivos armados a propósito: el header descomprimido no puede pasar de 256 MB (`MAX_HEADER_BYTES`) y el reloj de la partida de 7 días (`MAX_DURATION_MS`). Los mensajes de chat que no cumplen el contrato se descartan. `tests/test_malformed.py` incluye un fuzz con semilla que necesita el replay de `fixtures/`: `FUZZ_RUNS=2000 FUZZ_SEED=7 python -m pytest tests/test_malformed.py -k fuzz`.

## Cómo funciona

- **Cuerpo**: `mgz.fast` (acciones, sync, chat, postgame). El tiempo `t` de cada evento es la suma de los incrementos de sync, en ms de juego.
- **Chat**: se pasa tal cual. Además de lo que escriben los jugadores trae avisos del propio juego, en el idioma de quien grabó y con un marcador del jugador: `"<player_id,5,0> advanced to the Feudal Age."` (en DE, sin `destinationMap`). El visor los separa (`packages/viewer/src/notices.js`) y los usa como hora exacta de llegada a cada edad.
- **Header**: copia parcheada de `mgz/fast/header.py` en [`vendor/mgz_header.py`](src/aoe2_parser/vendor/mgz_header.py) (MIT, ver `LICENSE.mgz`). `mgz` 1.8.51 soporta hasta save 66.6; los parches están marcados con `aoe2-replays patch`:
  - 67.2 en adelante: cada registro de jugador en la sección DE termina con un `de_string` extra.
  - 67.2 en adelante: el final de la sección DE trae dos `de_string` más antes del último.
  - Campañas: uno de los bytes después del mod es un `de_string` con el nombre de la misión, y los datos de su IA tienen tiras de ceros que no son el final: los metadatos se buscan por su forma. El escenario y la sala no tiran abajo la partida si fallan (no se usan). En el cuerpo, la operación 5 (12 bytes, solo en campañas) se saltea y una acción que `mgz` no conoce sale como `DE_UNKNOWN_<id>` con su `player`, si su largo cuadra ([46](../../tasks/done/46-devolucion-del-coach.md)).
- **Acciones**: [`vendor/mgz_actions.py`](src/aoe2_parser/vendor/mgz_actions.py) corrige `mgz.fast.actions` (también marcado `aoe2-replays patch`):
  - 68.9: `SPECIAL` y `UNGARRISON` tienen un byte más antes de los IDs (29 y 21) que lo que lee `mgz`, así que los IDs salían corridos un byte (28824 como 7378944). Se leen desde el final. Los replays guardados antes de este arreglo los traen mal; el visor los corrige al cargarlos.
  - `MOVE` y `ORDER` dicen si la orden se encoló con Shift: el segundo de los 6 bytes que `mgz` saltea después de `selected` vale 1. Sale como `"queued": true` (solo cuando lo está). `BUILD` lo trae en el byte 26 (el primero después del ID del edificio y un `short`): vale 1 en el 95 % de las construcciones que un grupo recibe a menos de 3 s de otra. Comprobado en 68.9: casi todas las órdenes así a aldeanos que acaban de recibir un `BUILD` van a un árbol, una mina o una oveja al lado del edificio, como "construir y después recolectar". El primero de esos bytes también vale 1 a veces (en pocos `MOVE`): sin identificar.
  - Lo que `mgz` saltea o lee mal, comprobado en 10 partidas de 68.9 ([32](../../tasks/done/32-datos-sin-leer.md)): `UNGARRISON` con `target_id` saca solo esa unidad (`back_to_work: true` si vuelve a su trabajo); `BUILD` de una casa dice cuál de sus 3 dibujos tiene (`variant`); `DE_MULTI_GATHERPOINT` (punto de reunión de varios edificios), `DE_107_A` (aldeanos a refugiarse) y `DE_107_B` (un edificio; no se sabe qué hace) traen sus `object_ids`; el objeto de `DE_TRANSFORM` es el segundo número. `WALL` y la orden de guarecerse (`SPECIAL` 5) también dicen si se dieron con Shift.
  - `SPECIAL` según `order_id`: 1 y 2 pliegan y despliegan trabuquetes, 4 saca de la cola, 5 guarece, 8 manda a depositar lo que llevan los aldeanos. Con Shift viene sumado 256: 260 saca 5 de la cola de una vez y 261 guarece ([33](../../tasks/done/33-motor-rapido-y-ordenes.md)).
- **Objetos del mapa**: `variant` es el cuadro de su gráfico: qué árbol, mina o planta es de las de su tipo, o hacia dónde mira una unidad o un animal (de 16). Los que el header marca como muertos (estado 7: de 100 a 200 árboles por partida, encimados sobre uno vivo) no se incluyen.
- **Cámara**: el replay guarda dónde miraba quien grabó en cada paso (`VIEWLOCK`, unas 100 000 veces por partida). `camera` deja un punto cada vez que se movió una casilla o más, con 250 ms entre puntos como mínimo. El zoom no está.
- **Terreno**: "Water, Shallow" (el río de Highland) es `water`: no se cruza a pie, a diferencia de "Shallows". Antes del 18/11/2026 salía como `shallows`; el visor decide por el nombre, así que los replays guardados se ven igual.
- **Selección**: una orden sin `object_ids` es para la selección anterior del jugador. Las órdenes a unidades (`MOVE`, `ORDER`...) usan la última selección de unidades: un `DE_QUEUE`, `RESEARCH` o `GATHER_POINT` en el medio no la cambia (medido: ~120 órdenes por partida caen después de uno de esos).
- Civilización, color y equipo salen de la sección DE (en la sección de jugadores del header esos campos no son confiables en 68.9). Posiciones iniciales y objetos salen de la sección de jugadores.

## Contrato (schema_version 1)

```jsonc
{
  "schema_version": 1,
  "game": {
    "game_version": "VER 9.4", "save_version": 68.9, "build": 185872,
    "untested_version": false,      // save más nuevo que el último probado
    "duration_ms": 51091, "world_time_ms": 51091, "speed": 1.69,
    "population_limit": 200, "victory_type_id": 1, "starting_age_id": 0,
    "treaty_length": 0, "multiplayer": true,
    "shared_exploration": true,     // visión aliada compartida desde el inicio; opcional en replays anteriores
    "reveal_map": "explored",       // normal | explored | all_visible | no_fog; null si no se encuentra (opcional)
    "recorded_by": 8,               // jugador que grabó; null si no se sabe (opcional)
    "players": [{ "number": 1, "name": "…", "profile_id": 123, "civilization_id": 28, "civilization": "Khmer",
                  "color_id": 1, "team_id": 2, "is_ai": false, "start": { "x": 121, "y": 22 },
                  // ELO antes de la partida en las tablas del juego (3: 1v1, 4: equipos), del final del archivo. Opcional.
                  "ratings": [{ "leaderboard_id": 3, "rating": 995, "rank": null }] }]
  },
  "map": { "id": 12, "name": "Black Forest", "size": 220, "terrain": [/* size*size */], "elevation": [/* size*size */] },
  "initial_objects": [{ "id": 31035, "player": 1, "type_id": 109, "class_id": 80, "x": 121, "y": 22,
                         "variant": 7 }],  // y "amount": comida, madera, piedra u oro que tiene; falta si no tiene, o en árboles con los 100 de siempre
  "timeline": [{ "t": 3187, "type": "RESEARCH", "player": 1, "technology_id": 22, "object_ids": [31035] }],
  "chat": [{ "t": 31454, "player": 3, "channel": 0, "message": "gg" }],
  // Recursos en reserva de cada jugador (comida + madera + oro + piedra) según el juego, cada ~17 s.
  // Opcional: los replays parseados antes no lo traen.
  "resource_totals": [{ "t": 61808, "players": { "1": 400, "2": 515 } }],
  // Lo que el juego contó de los objetos de cada jugador en ese mismo momento.
  // Opcional: los replays parseados antes del 07/12/2026 no lo traen.
  "object_totals": [{ "t": 11590, "players": { "3": {
    "count": 13,                    // unidades y edificios, con cimientos; en las peleas también cadáveres y proyectiles
    "shown": 26,                    // 2 por objeto dibujado (los cimientos no)
    "held": 400,                    // recursos en los objetos: animales, lo que llevan los aldeanos
    "type_sum": 9502,               // suma de sus type_id (el de un aldeano dice su oficio)
    "id_sum": 406801,               // suma de sus id
    "position_sum": 235900          // suma de x + y, por 100
  } } }],
  // Dónde estaba centrada la cámara de quien grabó. Opcional.
  "camera": [{ "t": 104, "x": 98, "y": 201 }],
  // Solo los IDs que aparecen en esta partida. name puede ser null si aocref no lo conoce.
  "legend": {
    "terrain": { "113": { "name": null, "category": "forest" } },
    "objects": { "66": { "name": "Gold Mine", "category": "gold" } },
    "technologies": { "22": "Loom" }
  }
}
```

`terrain` y `elevation`: el tile (x, y) está en el índice `y * size + x`. Los IDs de terreno pasan de 127 ("Forest, Spruce" es 131): hasta el 22/11/2026 salían negativos (−125) porque `mgz` los leía con signo; el visor corrige los replays guardados antes. `reveal_map` es la opción "Revelar mapa" de la sala: con `explored` el terreno se ve desde el inicio pero la niebla de guerra sigue ocultando al enemigo. En el save 68.9 `mgz` lee la sala en un lugar equivocado; el parche la busca cerca del final del header por el tamaño del mapa y la población. `resource_totals` sale de los `sync` de DE (`total_res` de `mgz.fast`): es el número que tenía el juego, no una estimación; no viene separado por recurso. `object_totals` sale de los mismos `sync` ([`vendor/mgz_sync.py`](src/aoe2_parser/vendor/mgz_sync.py)); comprobado en 68.9 con jugadores que todavía no se movieron, donde las sumas dan exactas con los objetos del header (el centro urbano cuenta 5 de sus 6 partes: falta la 890). `color_id` es base 0 (0 azul … 7 naranja). Categorías de terreno: `grass forest water deep_water shallows sand road snow farm rock`; de objetos: `tree gold stone berries relic animal unit building decoration`. Los nombres salen de `aocref` (instalado, no copiado: no tiene licencia publicada); las categorías y los overrides para IDs nuevos están en [`reference.py`](src/aoe2_parser/reference.py). Los campos de cada evento del `timeline` dependen del `type` (los que da `mgz.fast`, con `player_id` renombrado a `player`). `MOVE`, `ORDER` y `BUILD` llevan además `queued: true` si se dieron con Shift (opcional: los replays parseados antes del 03/12/2026 no lo traen). `variant`, `amount`, `recorded_by`, `ratings`, `camera` y `back_to_work` están desde el 08/12/2026.

## Pendiente

Servicio FastAPI con límites de tiempo y memoria, más fixtures de otras versiones, ver [`tasks/done/01-parser.md`](../../tasks/done/01-parser.md).
