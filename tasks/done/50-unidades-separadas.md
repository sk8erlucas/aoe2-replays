# 50 · Unidades separadas

Tercera tanda del pedido del 23/12/2026 ([48](./48-fidelidad-visual.md), [49](./49-reliquias-comercio-y-minimapa.md)).

## El problema
El replay dice adónde se mandó a cada unidad, y el motor deja grupos enteros en el mismo punto. En cuatro partidas, del minuto 10 en adelante, entre el 14 y el 31 % de las unidades estaba exactamente donde otra, y entre el 18 y el 41 % encimada. Un ejército parecía un solo soldado. En el juego las unidades chocan y se corren.

## Qué se hizo
- **`spread.js`** empuja a las unidades encimadas hasta que cada una tiene su lugar, con el tamaño que da el juego (`r` en `game-data.json`). Ninguna termina a más de 2,5 casillas de donde la tiene el motor, ni es empujada a un edificio, un árbol, el agua o (los barcos) la tierra.
- Entran las que caminan, esperan o pelean. Los que recolectan o construyen ya tienen su lugar.
- Se deslizan a su lugar a 1,5 casillas por segundo de juego como mucho, para que nadie salte cuando cae un vecino. Al saltar en el tiempo aparecen ya ubicadas.
- Es solo dibujo: `stateAt` no cambia. El cursor, las barras de vida y los proyectiles usan la posición que se ve.
- **Impactos.** Las piedras de catapultas y trabuquetes levantan polvo donde caen (`volleysAt`). Van aparte de `shotsAt`, que `tools/measure` compara con el juego.

## Mediciones
Encimadas (a menos del 70 % de lo que ocupan juntas): de 18, 33, 29 y 41 % a 0 % en 66.3, 522164674, 526507070 y 526764330. Cuesta entre 2 y 4 ms por cuadro en promedio y hasta 17 ms en el peor momento, medido en Node con una separación desde cero.

## Qué es estimado
El lugar exacto de cada unidad y la velocidad a la que se corre. El juego guarda formaciones y empuja distinto.
