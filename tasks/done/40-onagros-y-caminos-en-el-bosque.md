# 40: Onagros que abren caminos en el bosque

Reporte de Lucas del 11/12/2026 sobre la partida [526965921](https://aoe2replays.sitemaster.com.ar/m/526965921-michi-4v4?p=397671), 4v4 en Michi, 94 min. En el minuto 51:56 había unidades caminando entre árboles que los onagros ya habían volteado. Sigue a [39](./39-onagros-caza-y-granjas.md). El replay está en `fixtures/` (fuera de git).

## Qué pasaba
Los jugadores despejan el bosque con clic derecho de los onagros **sobre los árboles**, no solo con "atacar el suelo". El motor leía ese clic como "juntar madera" y `#planIds` daba esos IDs por aldeanos: los 18 onagros de Pablo eran aldeanos y no volteaban nada.

## Hecho
- [x] **Quien ataca el suelo no es aldeano** (`#planIds`): en las 8 partidas de `fixtures/`, ninguno de los 701 IDs que atacaron el suelo construyó nada. Sus clics sobre árboles (y los de quienes van con ellos, si al menos la mitad del grupo ataca el suelo) tampoco cuentan como de aldeano.
- [x] **Onagro mandado a un árbol**: le dispara desde su alcance hasta que cae y se queda ahí (`#command`, `#groundFire` con `tree`). Las demás unidades solo caminan, como antes.
- [x] **Onagros en pelea**: cada disparo a una unidad o un edificio también voltea los árboles de su explosión (`#hit`).
- [x] **Daño del disparo al suelo** a las unidades y edificios enemigos dentro de la explosión (`#hitGround`). En el juego el asedio también lastima a los propios: no se modela, porque las posiciones son estimadas.
- [x] **Tipo mejorado en las peleas**: las mejoras de unidad entran a medida que terminan (`#upgradeAlive`), así que un Paladín ya no pelea como Caballero durante la simulación. `#applyUpgrades` las vuelve a calcular al final.
- [x] **Órdenes que muestran un camino abierto** (`#openedWood`): en el juego, un clic sobre un árbol es una orden sobre ese árbol, así que un `MOVE` (o ataque en movimiento, o patrulla) en su casilla dice que ya no estaba. Desde que alguien tiene onagros, esa orden voltea los árboles a 1,25 casillas (la explosión del Onagro). Tiene que haber otra orden así a 3 casillas o menos, para descartar clics sueltos o en el minimapa (estimado). Se aplica en el momento de la orden: el árbol pudo caer antes.

Movimientos que caen en la casilla de un árbol que estaba al empezar la partida:

| Minutos | 526965921 (Michi) | 522363603 (Black Forest) |
|---|---|---|
| 0-10 | 2 de 263 | 3 de 336 |
| 30-40 | 19 de 115 | 3 de 163 |
| 50-60 | 267 de 426 | 11 de 233 |

## Medido
En la partida del reporte, órdenes de atacar el suelo de Pablo y mostlyharmless42 con árboles alrededor que los voltearon todos: de 92 a 133 sobre 135.

`tools/measure/objects.mjs` sobre 5 replays (526965921, 522164674, 522363603, 525175086 y 526764330):

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 87,9 % | 88,8 % |
| Muertes tarde | 11,3 % | 10,4 % |
| Unidades encimadas al atacar | 0,6 % | 0,4 % |
| Posición pasado el minuto 40 (típica) | 6,15 casillas | 5,91 casillas |
| Posición 30-40 min (típica) | 1,96 casillas | 1,98 casillas |
| Motor, partida del reporte | 12,6 s | 11,6 s |

## Quedó para después
- Onagros que nunca atacan el suelo y solo hacen clic en árboles: siguen pareciendo aldeanos.
- Las alabardas de ferrics_helm que figuran atacando el suelo junto a sus Houfnice: son 6 IDs que seguramente son asedio.
