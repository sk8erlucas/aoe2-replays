# 62 · Voces al seleccionar, volumen del trabajo y filas que se deslizan

Pedido del 25/12/2026, sobre la lista de mejoras de [61](./61-sonidos-y-orden-por-puntaje.md).

## Qué quedó
- **Volumen del trabajo**: `sounds.py` sube los golpes de trabajo grabados muy bajo hasta el pico del hacha (`WORK_PEAK`, −15 dB), antes de recortar el silencio (con el volumen original se perdía el final). Construir pasó de −50 a −33 dB de promedio y minar, de unos −48 a −40; el hacha está entre −31 y −34.
- **Voces al seleccionar**: un clic en una unidad, un animal o un edificio reproduce su sonido de selección del juego, también en pausa y de cualquier jugador. No suenan los animales ya cazados, los edificios sin terminar ni las minas. Van en un archivo nuevo, `voices.m4a` (541 KB), y al final de cada entrada de `units` y `buildings` en `sounds.json`. La mayoría de los edificios usa al seleccionarlo el mismo evento que al terminarlo.
- **Filas que se deslizan** (`useRowSlide`): en el puntaje y en los paneles, la fila que cambia de lugar llega en 0,35 s. Los deslizamientos se suman, para que a x16 no salte. Con "reducir movimiento" en el sistema no hay animación. En el video exportado el orden cambia sin deslizarse.
- **Panel de selección en pausa**: decía "No está en el mapa en este momento" al elegir algo con la partida en pausa, porque leía el dato del cuadro anterior.

## No se va a hacer
- **Derrumbe animado de los edificios**: no suma lo suficiente para lo que cuesta (3,4 GB de gráficos en el juego, habría que elegir cuáles). Decidido por Lucas; está en [DECISIONS](../../docs/DECISIONS.md).

## Probado
- Volumen medido en los archivos generados.
- Chrome sin ventana: al hacer clic en aldeanos y en un centro urbano suenan, el panel en pausa muestra lo elegido, y al saltar de 25 a 10 minutos las 18 filas se deslizan y quedan en su lugar.
