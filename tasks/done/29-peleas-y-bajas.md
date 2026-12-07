# 29: Peleas: bajas contadas por el juego y unidades que no siguen de largo

Reporte de Lucas del 07/12/2026: en las peleas grandes muchas unidades siguen de largo en vez de atacar, o se ven vivas cuando ya murieron.

## Qué se encontró
**El replay dice cuántas unidades pierde cada jugador, cada pocos segundos.** En los datos del juego cada unidad muerta deja un cuerpo con 300 de "descomposición" que baja 1 por segundo (los escombros de un edificio, 60). `held`, de `object_totals` ([28](./28-datos-exactos-del-juego.md)), suma lo que tienen los objetos de un jugador: cada muerte es un salto de 300 que se va apagando. `losses.js` lo despeja.

Comprobado contra algo independiente, las muertes que muestran las órdenes (un soldado que falta cuando se vuelve a mandar a su grupo, [26](./26-vida-y-muertes.md)): en 9 partidas, 3624 de 3714 ventanas de hasta 60 s (97,6 %) tienen bajas de ese jugador. Por azar sería el 44 %.

Los barcos no dejan cuerpo: no están en esa cuenta, y sus bajas se siguen estimando como antes.

Es una cuenta, no una lista: dice cuántas y cuándo, no cuáles. Puede errar por una o dos cuando caen muchos edificios o se suman animales.

**Por qué seguían de largo:**
- Al caer su objetivo, una unidad mandada a atacar esperaba hasta 25 s sin hacer nada.
- Una orden sobre un enemigo sin ID conocido era un "mover".
- Si llegar al objetivo le llevaba más de 25 s, el ataque vencía en el camino.
- El asedio no disparaba solo, y todos los que tiran peleaban a 5 casillas, cualquiera fuera su alcance.

## Hecho (07/12/2026)
- [x] **Bajas ancladas al juego** (`LossLedger`, `#settleLosses`): en cada intervalo no mueren más unidades que las que contó el juego, y si faltan, caen las que nadie vuelve a nombrar: primero las heridas, después las que tienen un enemigo cerca y por último los soldados que llevan más tiempo sin órdenes. Las muertes que muestran las órdenes se ubican dentro de su ventana donde hubo bajas.
- [x] **Edificios de una base arrasada** (`#razeMissing`): si el motor tiene claramente más objetos que los que contó el juego, caen los edificios más cercanos al enemigo. Cuáles es estimado.
- [x] **Pelea**: al caer el objetivo siguen con el próximo; la orden sobre un enemigo desconocido es un ataque a lo que haya ahí; el asedio dispara solo (menos arietes, trabuquetes, petardos y torres de asedio); cada uno pelea a su alcance, con mejoras. La pelea se mira cada 2 s (antes 3).
- [x] **Partidas guardadas**: `MATCH_PARSER_REVISION` 5. Las online se vuelven a procesar solas al abrirlas, si Microsoft todavía tiene el replay. Los replays subidos antes no tienen estos datos: hay que subirlos de nuevo; hasta entonces solo les llegan los arreglos de la pelea.

### Medido
Muertes que muestran las órdenes, con un motor que no mira esa evidencia (`tools/measure/objects.mjs`, 9 partidas, ±15 s):

| | Antes | Ahora |
|---|---|---|
| A tiempo | 33,4 % | 87,3 % |
| Tarde | 55,9 % | 9,8 % |
| Nunca | 8,3 % | 3,0 % |

En 6 de esas partidas: objetos de más sobre los que contó el juego (desde el minuto 20), de 3,1 en promedio y 118 en el peor caso a 0,7 y 16. El motor tarda 13,1 s en total (antes 14,4). Los soldados que todavía pasan al lado de un enemigo sin atacar casi siempre están cumpliendo una orden de moverse, como en el juego.

El visor usa además la evidencia, así que esas muertes caen siempre en su ventana. Para las demás no hay con qué comparar una por una.

Visto en el visor (Chrome headless, `522846419`, minutos 47 y 52), no contra el juego. Lo que falta está en [`PENDIENTES.md`](../PENDIENTES.md).
