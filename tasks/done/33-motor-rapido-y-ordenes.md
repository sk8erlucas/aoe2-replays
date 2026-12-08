# 33: Motor más rápido y órdenes que faltaban

Pedido de Lucas del 08/12/2026: avanzar pendientes y ver qué más se puede mejorar.

## Abrir una partida larga
El motor simulaba toda la partida de una vez y la página quedaba congelada mientras tanto.

- [x] **La mitad del tiempo**: de 96 a 50 s entre las 10 partidas de `fixtures/`, medido seguido en la misma máquina. Casi todo sale de declarar los campos de `Unit` en el constructor: agregados de a uno daban 976 formas distintas de objeto en una partida, y V8 lee mucho más lento así. Estos cambios no tocan el resultado: se comparó todo lo que decide el motor en las 10 partidas, antes y después.
- [x] **Sin congelar la página**: `Replay.build` simula en tandas de 24 ms y avisa cuánto va. La web muestra una barra. En la partida más pesada (78 minutos, 8 jugadores), en Chrome, la pausa más larga al armarla fue de 0,6 s. `new Replay` sigue igual, para tests y herramientas.

No hizo falta un Web Worker: habría que copiar el resultado entero entre hilos y el visor usa los métodos del motor.

## Órdenes
| Orden | Qué es | Comprobación |
|---|---|---|
| `SPECIAL` 260 (4 + 256) | Sacar de la cola con Shift: 5 de una vez | En `522846419`, 40 Huskarls encolados en 9 cuarteles devolvieron unos 2860 recursos con 20 órdenes; de a uno serían 1560 como mucho |
| `SPECIAL` 261 (5 + 256) | Guarecerse, con la misma marca | Solo 3 casos: dos al propio centro urbano y uno a un ID sin vincular. Deducido del anterior |
| `DE_TRIBUTE` en 0 | Está bien leído: el juego manda uno por cada jugador, y en 0 a los que no reciben | Bytes de una muestra; en 22 de las 31 tandas hay un solo envío con recursos, y hasta 3 |

- [x] **Cancelar con Shift**: antes se ignoraba y salían unidades que nunca existieron. La marca ya venía en los datos, así que también mejora los replays guardados.
- [x] **Cancelar con la cola vacía**: si el motor ya había sacado todo, el jugador no tenía lugar para más población y esas unidades seguían adentro. Se cancela la última que ninguna orden nombra, hasta 2 minutos después (estimado).
- [x] **Ir a depositar** (`SPECIAL` 8): el aldeano sale en ese momento hacia el depósito y vuelve.
- [x] **Trabuquetes**: desplegados desde que atacan hasta que se mueven. Antes disparaban plegados.
- [x] **ELO en los replays subidos**: es el de antes de la partida. Igual al de aoe2companion en los 70 jugadores de las 10 partidas, y el que ganó 15 con 1076 aparece en la siguiente con 1091.

## Medido
`tools/measure/objects.mjs`, antes y después de las órdenes:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 87,5 % | 88,3 % |
| Muertes que el motor nunca tiene | 3,1 % | 3,3 % |
| IDs a menos de 10 s de su creación | 88,9 % | 89,0 % |
| Posición media, minutos 10 a 20 (casillas de error típico) | 0,73 | 0,71 |
| Posición media, minutos 20 a 30 | 0,99 | 0,97 |
| Posición media, desde el minuto 40 | 4,50 | 4,47 |
| Aldeanos con carga a través de un edificio | 1,21 % | 1,26 % |

## Probado y descartado
- Cancelar la última de la cola también cuando el ícono no existe pero queda algo adelante: empeora los IDs y las posiciones.
- El alcance real del trabuquete (16 casillas en vez de 10): empeora las muertes a tiempo (87,4 %) y las posiciones.

Lo que sigue está en [`PENDIENTES.md`](../PENDIENTES.md).
