# 38: Formaciones que se juntan, colas después de pelear y reliquias

Pedido de Lucas del 10/12/2026: avanzar pendientes, y después "meter más mejoras". Se tomaron tres del motor: lo que quedó de las formaciones de [37](./37-formaciones-y-cargas.md), las colas con Shift después de pelear y los ingresos de las reliquias.

## Formaciones
- [x] **Formarse antes de salir** (`#formUp`): con una formación elegida, un grupo al que se le ordena mover, atacar moviéndose o patrullar primero toma la forma alrededor del medio de donde está parado, cada uno a su velocidad. Sale cuando llega el último y camina hasta su lugar al paso del más lento, como desde el plan 37.
- No se forma si alguno está a más de 12 casillas del medio (`FORM_UP_REACH`, estimado: un grupo desparramado por el mapa sale directo, como antes) ni si ya están todos a una casilla de su lugar (`FORM_UP_SLACK`). Una orden con Shift tampoco: sigue desde donde termina la anterior.
- El juego forma alrededor de su propio líder, no del medio del grupo: el lugar exacto es estimado.
- [x] **Filas según quién va adelante**: los lugares de la primera fila se daban por orden de ID, así que el que encabezaba una columna podía cruzar al fondo. Ahora, entre los de cuerpo a cuerpo (y después entre los de rango), los que van más adelante quedan en las primeras filas.

## Colas con Shift después de atacar una unidad
- [x] Lo que el jugador encola con Shift mientras su unidad ataca a otra unidad espera a que esa caiga (`attackQueue`, `#nextAttack`), como ya pasaba con los edificios. Antes se cumplía en el momento: el soldado dejaba de pelear y se iba.
- Si el ataque se corta por el tope del motor (`ATTACK_HOLD_MS`, 25 s) con el objetivo todavía en pie, sigue con lo encolado. Vale para cualquier unidad, también aldeanos y unidades lejos de enemigos (`#releaseAttackQueue`, revisión de CodeRabbit: antes podían quedar esperando para siempre).
- Lo encolado después de recolectar se sigue descartando (recolectar no termina en el motor).

## Reliquias
- [x] **Monjes con reliquias** (`#carryRelics`): un monje mandado a una reliquia la levanta cuando llega (si otro no la levantó antes) y la deja en un monasterio (o iglesia fortificada) de su jugador al que se lo manda después. Las órdenes encoladas con Shift (reliquia, monasterio, otra reliquia...) se cumplen una después de la otra: el monje hace el recorrido entero. Si muere con la reliquia, queda donde cayó; si el monasterio cae, la reliquia queda ahí.
- [x] **Oro de las reliquias** en el stock estimado (`stockAt`): 0,5 de oro por segundo de juego por reliquia (`RELIC_GOLD`, el del juego). Los bonus de civilización (aztecas, borgoñones) quedan para la corrección con los totales del replay.
- [x] **En el mapa**: la reliquia desaparece cuando la levantan y vuelve a aparecer donde la dejan caer (`relicAt`).
- [x] **En el panel**: columna "Rel." en la pestaña Resumen, con las reliquias en monasterios de cada jugador (`relicsAt`).
- [x] **IDs de monjes**: una orden sobre una reliquia dice que el ID es un monje (`#orderWants` → `'monk'`, `#isKind`). Antes muchos monjes se ligaban a aldeanos, porque su primera orden era un clic en el monasterio.
- Una reliquia ya no se "recolecta": antes cualquier unidad de tierra mandada a una entraba como recolectando.
- [x] **Correcciones de la revisión de CodeRabbit**:
  - Una orden sin IDs vale para los monjes elegidos antes (`selectionTracker`).
  - Órdenes del mismo momento, en el orden del replay.
  - Un `MOVE` encolado entre medio también corre la hora de salida de lo que sigue.
  - Una reliquia la tiene un solo monje a la vez: si otro ya la reclamó, el segundo no la levanta.
  - El monasterio tiene que estar en pie cuando el monje llega, no cuando se da la orden.
  - Una reliquia que sigue en el monasterio al final cuenta hasta el final (antes `relicsAt` daba 0 en el último instante).
  - Los monasterios que el motor tira después (`#razeMissing`) también sueltan sus reliquias y dejan de dar oro (`#settleRelics`, que vuelve a calcular el stock).

## Medido
Con `tools/measure/objects.mjs` sobre los 10 replays de `fixtures/` (parseados de nuevo, para tener `object_totals`), antes y después de todo:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 86,8 % | 87,2 % |
| Muertes que no llegan | 3,4 % | 3,3 % |
| Posición pasado el minuto 40 (típica) | 4,48 casillas | 4,50 casillas |
| IDs en la unidad entrenada cuando se crearon | 90,39 % | 90,22 % |

Lo demás, dentro del ruido (la posición tardía, con las correcciones de la revisión, vuelve casi a lo de antes).

Reliquias: 25 en monasterios en 7 de las 10 partidas (ninguna antes). El `drift` (lo que el juego tiene de más sobre la estimación) no baja: con el oro de las reliquias el stock paga compras que antes se daban por rechazadas (31 y 12 más en dos de las partidas), y esas compras bajan el stock. Lo que mejora es de qué recurso es lo que entra.

## Quedó para después
- Las puertas abiertas y cerradas según las unidades que pasan: los gráficos de las puertas abiertas no están entre los que se extrajeron (488, 491, 666 y 674 son las puertas reforzadas, con 4000 de vida). Necesita otra corrida del extractor con el juego.
- Bonus de civilización de las reliquias, y que el enemigo saque reliquias de un monasterio.
