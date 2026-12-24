# 60 · Ovejas y animales de pastoreo

Pedido: "las ovejas o animales similares se ven mucho al inicio de la partida; queda mal que al acercarse no se conviertan del color del jugador y no tengan animación".

## Qué quedó
- **Dueño, como en el juego**: los animales de pastoreo (ovejas, cerdos, pavos, cabras, búfalos, llamas, vacas, gansos...) pasan al primer jugador que llega a verlos y se pintan de su color.
  - Cada 2 s de juego el motor mira qué unidades de los jugadores andan a 3 casillas o menos de cada animal (la vista de todos los arreables en el juego). Si su dueño no tiene a nadie cerca y otro jugador sí, pasa al más cercano. Si están los dos, se queda con el que lo tenía.
  - Una orden de un jugador sobre el animal (moverlo, o mandar a alguien a juntarlo) también lo hace suyo desde ese momento: a veces lo encontró donde el motor no lo ve.
  - El cambio de dueño es como una conversión: sigue con el mismo ID en otra `Unit` (`was` apunta a la de antes).
  - Los animales con dueño nunca atacan: una orden sobre un enemigo solo los mueve.
  - Es estimado: el replay no guarda quién encontró a cada animal. En DE hasta las ovejas del arranque aparecen de Gaia en `initial_objects`; con esto pasan al jugador a los pocos segundos.
- **Animación**: los animales que dan comida (de pastoreo y de caza) caminan cuando se mueven y, quietos, pastan, con los gráficos del juego en sus 16 direcciones. Cada uno arranca su ciclo en otro momento (según su ID), así que no se mueven todos juntos.
  - `tools/sprites/animals.py` suma al atlas la caminata (8 cuadros) y el pastoreo (10 cuadros) de cada uno en `animals` del manifiesto, con la duración de cada ciclo. Son unos 18 MB en páginas que se bajan solo si hay ese animal a la vista.
  - Sin esos cuadros (o con el animal ya cazado) se dibuja como antes: un cuadro quieto por dirección, o el cuerpo.

## Mediciones (`tools/measure`)
Con tres fixtures, antes y después:
- `objects.mjs`, mediana motor menos juego en los minutos 0–10: −5 → −1; distancia p90 de las posiciones en esos minutos: 2.13 → 1.52.
- `stock.mjs`: igual en los minutos 0–10 y parecido en el resto; unidades rechazadas, 209 → 197.

## Pruebas
- `engine.test.js`: un aldeano que camina hasta una oveja se la queda, una orden sobre otra también, y la que nadie ve sigue siendo de Gaia.
