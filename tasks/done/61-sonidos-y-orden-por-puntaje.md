# 61 · Sonidos corregidos y orden por puntaje

Pedido del 25/12/2026: la oveja sonaba como la conversión de un monje; el grito de muerte es solo de las unidades que el jugador elimina; las banderitas de edad sin margen arriba; y los jugadores ordenados por puntaje, sin separar los equipos.

## Qué quedó
- **Oveja encontrada**: suena `Play_Animal_Discovered`, el evento del juego para eso (se encontró por su nombre, como los demás avisos). Solo lo oye el jugador que se la queda. La conversión del monje sigue con su sonido.
- **Muertes**: una unidad grita cuando su jugador la elimina. Las que caen en una pelea no suenan. Es la regla que dio el usuario: los datos del juego traen un solo sonido, el del gráfico de muerte, y no dicen cuándo se oye. Los animales cazados o faenados siguen sonando.
- **Peleas grandes**: los golpes, el trabajo y el ambiente dejan siempre 4 voces libres de las 14, para no tapar los avisos.
- **Orden por puntaje** (`rankPlayers`, en `scoreBoard.ts`): arriba el equipo con mejor promedio (el número que muestra su línea) y, dentro de cada equipo, de mayor a menor. Se recalcula cada segundo de juego. Vale para el puntaje, los paneles y el video. La lista del panel lateral queda fija, porque es para elegir jugador.
- **Banderitas de edad**: 6 px de margen arriba.
- **Número de equipo**: la lista lateral decía "E2" donde el puntaje decía "Equipo 1". En el replay el 1 es "sin equipo": ahora los dos muestran el mismo número.
- **Sonidos en desarrollo**: React monta dos veces los componentes y el visor dejaba de esperar el primer clic, así que no sonaba nada (`dispose` en `gameSounds.ts`).

## Probado
- Tests de `sounds.js` (eliminada, caída en pelea, oveja encontrada) y de `scoreBoard.ts` (orden, empates, sin equipos).
- Chrome sin ventana, en una partida de 4 contra 4: el orden cambia a los 10, 25 y 45 minutos según el puntaje, y al encontrar ovejas suena el recorte nuevo.
