# 46 · Devolución de un usuario del parser (issue #81)

Pedido de Lucas del 21/12/2026: revisar lo que contó quien arma un entrenador de AoE2 sobre el parser y el motor ([#81](https://github.com/sk8erlucas/aoe2-replays/issues/81)) y arreglar lo que convenga.

Para probar se usaron las 137 grabaciones de la carpeta del juego de Lucas (saves 67.2, 68.0 y 68.9: multijugador, contra la IA y campañas), leídas en su lugar: no se copiaron al repo ni a `fixtures/`.

## Parser
| | Antes | Ahora |
|---|---:|---:|
| Multijugador (67.2, 68.0 y 68.9) | 44 de 115 | 115 de 115 |
| Un jugador (campañas y contra la IA) | 1 de 22 | 22 de 22 |

Las 12 partidas de `fixtures/` dan el mismo JSON, byte por byte.

- **67.2 y 68.0.** Los dos parches de 68.9 (un `de_string` al final de cada jugador y dos antes del último de la sección DE) ya hacían falta desde 67.2. Faltaban todas las partidas de febrero a septiembre de 2026.
- **Campañas.** Uno de los 33 bytes que se saltean después del mod es un `de_string`: vacío salvo en las misiones de campaña, donde lleva su nombre (`fcam7`). La búsqueda del final de los datos de la IA a veces da con una tira de ceros que no es el final: si lo que sigue no son metadatos válidos, se buscan los metadatos por su forma (velocidad del juego, dueño y cantidad de jugadores; la cantidad incluye a la naturaleza, así que nunca es menos de 2). `parse_mod` solo se lee para UserPatch.
- **Escenario y sala.** No se usa nada de ahí (`reveal_map` se busca aparte), y algunas partidas fallaban ahí con el resto bien: un error en esa parte ya no tira abajo la partida.
- **Cuerpo** (`vendor/mgz_body.py`). La operación 5 aparece solo en campañas: 12 bytes, probablemente un disparador de la misión. La acción 42 (5 partidas, en mapas de escenario) no la conoce `mgz`: como trae su largo dos veces, si coinciden se guarda como `DE_UNKNOWN_42` con su jugador; si no, el archivo sigue rechazándose como dañado.

No hace falta subir `SCHEMA_VERSION` ni `MATCH_PARSER_REVISION`: lo que ya se leía sale igual, y una partida que fallaba nunca se guardó.

## Motor y visor
- **Bajas sin pelea** (`losses.js`). Con media cuerpo alcanzaba para contar una muerte, y la carga de los aldeanos sube y baja lo suficiente para que pareciera una. Ahora, si no murió nadie en los últimos 5 minutos, hace falta 0,8 de cuerpo. En 6 partidas: bajas en los primeros 6 minutos 87 → 52, muertes que muestran las órdenes cubiertas por el conteo 92,9 % → 92,6 %, a tiempo en el motor 85,3 % → 82,0 %. Exigir 0,8 siempre bajaba las falsas a 37, pero las muertes a tiempo caían a 71 %.
- **Minas.** `replay.mines` y `replay.resourceLeftAt(mina, t)`: lo que queda en cada mina de oro y piedra según quién trabaja ahí y a qué ritmo (estimado). Pasando el cursor por una mina, el visor lo muestra ("Mina de oro · quedan ~540 de 800"). Bajo la niebla, solo si se ve en ese momento: si no, diría quién mina ahí.
- **Ganador.** El archivo no lo guarda. `replay.winners` es el único bando con alguien que no abandonó, o `null`. El visor lo muestra en los replays subidos (las partidas online ya traen el resultado de aoe2companion) cuando termina la partida, con una aclaración al pasar el cursor.

## Experimentos que se descartaron
Con la posición exacta del juego (`position_sum`) como control, porque no interviene en ninguna de estas decisiones:

- **Elegir las bajas por peligro real** (soldados y edificios que disparan, no aldeanos enemigos). Aldeanos muertos a más de 15 casillas de cualquier peligro: 11,5 % → 10,3 %. La posición empeoró un poco y el motor tardó un 25 % más.
- **Punto de reunión sobre un recurso agotado.** La mayoría de los aldeanos que nunca tuvieron tarea salieron con el punto sobre un árbol o una mina ya agotados, y se quedan parados. Mandarlos al igual más cercano bajó los "sin tarea" (231 → 180, 385 → 312, 425 → 373) y mejoró el conteo de objetos, pero la posición empeoró en 3 de 6 partidas (en una, 1,86 → 2,79 casillas) y la economía pasó a estimar de más. Las tasas de recolección se ajustaron con esos aldeanos parados: hay que volver a ajustarlas junto con este cambio.

## Qué queda
- El reparto por recurso (según el issue, 30 % del stock en el recurso equivocado comparado con CaptureAge) y los "sin tarea": ver [Pendientes](../PENDIENTES.md).
- No se probó el visor en el navegador con una mina ni con el ganador: solo tests, tipos y build.
