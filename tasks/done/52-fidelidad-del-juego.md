# 52 · Fidelidad del juego

Pedido del 23/12/2026: que el visor se vea igual que el juego, con el juego instalado como referencia. Sigue a [48](./48-fidelidad-visual.md), [50](./50-unidades-separadas.md) y [51](./51-graficos-del-juego.md).

## Lo que ahora sale de los datos del juego
| Qué | Antes | Ahora |
|---|---|---|
| Escala | un tile de 86 px del gráfico original | 96 × 48 px, el del juego: unidades y edificios ocupan el lugar justo |
| Altura de las lomas | 0,25 de alto de tile por nivel | 0,5 (24 px por nivel) |
| Forma de las lomas | esquinas promediadas | cada esquina toma la mayor altura de sus tiles y el tile se parte en dos triángulos |
| Bordes de terreno | irregulares, dibujados por nosotros | prioridades, tipos y hojas de mezcla del juego (`blend.js`) |
| Proyectiles | líneas y círculos | su gráfico, velocidad, arco y altura de salida; salen en el momento justo del golpe |
| Impactos y fogonazos | polvo propio | partículas del juego |
| Fuego de los edificios | puntos al azar | los puntos exactos de cada edificio, según la vida que le queda |
| Banderas | una sola, propia | las de cada edificio, la de tropas adentro y la del punto de reunión |
| Nieve y estelas | no había | nieve alrededor de los edificios y estela de los barcos |
| Color de jugador | plano y con los tonos de la interfaz | los tonos del juego, con las sombras de la tela |
| Detrás de un edificio | la unidad a medio tapar | contorno del color del jugador, solo en la parte tapada |
| Ritmo de pasos, golpes y oficios | estimado | lo que dura cada animación |
| Cuadros al caminar / atacar | 6 / 5 (comunes) y 3 / 2 (las demás) | 12 / 10 y 6 / 4, y también los aldeanos (12 al caminar, 10 al trabajar) |

Media y Baja siguen con los cuadros de antes y no bajan los nuevos.

## Cómo se comprobó
- La altura de los objetos de dos replays coincide con las lomas partidas en triángulos. En los tiles con una sola esquina levantada no se sabe siempre qué diagonal usa el juego: se elige la más baja, que acierta cerca del 70 % de las veces.
- `objects.mjs` da las mismas posiciones, cantidades e IDs que antes en de-66.3, 526507070 y 522164674. Solo cambia cuántos proyectiles hay en el aire.

- Cada animación conserva sus cuadros anteriores y suma los intermedios: se comparó cada referencia con la corrida previa.

## Peso
Los atlas pasan de 271 a 391 MB, casi todo por los cuadros intermedios. Cada partida baja solo lo que muestra. Sin probar en un celular real.

## Estimado
- El teñido de los colores (`dye` en `sprites.js`): una mezcla con el brillo de la tela. No se miró el shader del juego: las reglas de Microsoft no permiten la ingeniería inversa ([LEGAL](../../docs/LEGAL.md)).
- El movimiento del agua y la luz de las lomas (`SLOPE_LIGHT`).

## No se hizo
- Animación de las unidades quietas y derrumbe de los edificios, por el peso. La sangre se dejó afuera.
- Comparar con una captura del juego en el mismo momento: falta el video de la lista manual.
