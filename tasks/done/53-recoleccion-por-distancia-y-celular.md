# 53 · Recolección según la distancia y visor en celular

Pedido del 24/12/2026: avanzar en la nube, sin la PC con el juego.

## Lo que junta cada aldeano
Antes, cada recurso entraba a una tasa promedio, igual para todos. Ahora la madera, el oro, la piedra y los arbustos salen de la carga y el ritmo de trabajo del juego más **la caminata real de cada aldeano** hasta su depósito (`gatherRate` con `trip`). A cada carga se le suman unos segundos fijos (`TRIP_EXTRA_S` en `palette.js`: 6 madera, 1 oro, 4 piedra, 0 arbustos), ajustados contra los totales exactos del replay en 7 partidas. Son estimados.

Además, el aldeano que sale con el punto de reunión sobre un recurso agotado va al igual más cercano, a no más de `RETARGET_RADIUS`. Antes se quedaba parado: 27 aldeanos en una sola partida.

## Mediciones
Promedio de 7 partidas (`tools/measure`), antes → después:

| | Antes | Después |
|---|---|---|
| Recursos inventados por jugador y minuto (neto) | 81 | 44 |
| Error medio del stock | 137,2 | 136,3 |
| Error en la cantidad de objetos | 6,79 | 6,64 |
| Error típico de posición (tiles) | 1,72 | 1,69 |
| Unidades rechazadas por falta de recursos | 473 | 443 |
| Bajas a tiempo | 79,6 % | 81,0 % |

Madera: el total estimado pasó de un 11 % de más a no tener desvío en el conjunto de las partidas. Por partida el desvío sigue siendo grande en los dos sentidos.

**Lo que no mejoró:** el error medio del stock casi no cambió. El sesgo bajó, pero la dispersión no. La piedra sigue sobrestimada y los arbustos subestimados, con pocos datos. Se midió con las mismas partidas del ajuste, no con otras.

## Visor en celular
Probado con Chromium emulando un iPhone 13, un 320 × 568 y un 750 × 342 acostado, con replays reales subidos a la web local:
- Los controles quedaban debajo de la pantalla: ahora el mapa toma lo que dejan las barras, y con los controles plegados siguen a la vista al bajar a los jugadores y eventos.
- Acostado se usaba la distribución de escritorio, con una franja mínima de mapa y el puntaje encima del encabezado. Ahora hay una sola fila arriba y el resto es mapa.
- La página tenía cientos de píxeles vacíos abajo.
- Visor insertado en iframes chicos: ya no queda una franja clara entre el mapa y los controles, ni el minimapa cortado.

Con la CPU frenada 4 veces: 10 s de carga en una partida de 2 jugadores y 26 s en una de 8 (48 minutos); 29 a 33 cuadros por segundo. Falta un celular real con Safari.
