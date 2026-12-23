# 48 · Que el visor se parezca más al juego

Pedido de Lucas del 23/12/2026: que la reproducción sea lo más fiel posible al juego. Se compararon capturas de dos partidas reales (`de-66.3`, Arabia; `de-66.6`, Arena) con cómo se ve el juego y se corrigió lo que más se notaba.

## Terreno
- **Pendientes.** Cada tile elevado se dibujaba como un escalón y dejaba franjas negras en las lomas. Ahora la altura se interpola entre esquinas (`relief.js`): lomas continuas, y las unidades suben y bajan de a poco. El clic y el cursor tienen en cuenta la altura (`toGround`).
- **Luz.** El sombreado de las lomas iba al revés que las sombras de los sprites, que caen hacia la izquierda. Ahora la luz viene de la derecha.
- **Bordes.** El pasaje de un terreno a otro seguía los rombos de los tiles. Ahora el borde es irregular, siempre igual para el mismo punto.
- **Mapa de lejos.** Las copas se pintaban en todo terreno "forest". En mapas de selva, hasta el pasto lo es (`Jungle Grass`), y el mapa entero quedaba verde oscuro, también en el minimapa. Ahora solo donde hay árboles.

## Recursos y edificios
- **Árboles talados.** El juego los voltea y la madera se junta del tronco caído. Esos gráficos ya estaban en los atlas y no se usaban. El motor guarda cuándo empezó la tala (`cutAt`) y el tronco aparece `TREE_FALL_MS` después.
- **Obras.** El edificio se levanta desde el suelo sobre tierra, con andamios, en vez de verse transparente.
- **Granjas.** Usan las tres texturas de obra del juego y la de granja agotada, y siguen las lomas.
- **Fuego.** Los edificios con menos de 75, 50 y 25 % de vida arden cada vez más, con humo. Al caer levantan polvo.

## Unidades
- **Ritmo.** Cada unidad golpea o dispara según su tiempo de recarga con las mejoras, y espera entre golpes. Antes el ataque se repetía sin pausa y todo disparaba cada 2 s: un trabuquete tira cada 10. El proyectil sale en medio del golpe.
- **Mirada.** Quien pelea mira a su objetivo. Los pasos y el trabajo de un grupo ya no van sincronizados.
- **Proyectiles.** Lo que ya salió sigue volando aunque su objetivo caiga o quien tiró se vaya.
- **Caídos.** Caen hacia un lado y quedan en el suelo antes de desvanecerse (9 s en total). Las máquinas y los barcos se hunden.
- **Pájaros.** Estaban quietos en el piso. Ahora planean en vueltas cerca de donde empezaron, con su sombra.

## Qué es estimado
Los 5 s hasta que cae el árbol, los 9 s del caído, el recorrido de los pájaros y en qué instante cae cada golpe. El fuego, el humo, los andamios y la caída son dibujo propio: el extractor no tiene esos gráficos.

## Mediciones
`tools/measure/objects.mjs` da lo mismo que antes (objetos, bajas y posición) en cuatro partidas: las dos de arriba, Graupel (526507070) y Arena 4v4 (522164674). Solo cambia cuántos proyectiles hay en el aire. También se miraron capturas de Graupel (agua, hielo y barcos), Arena 4v4 y Michi (526764330). Es un cambio de cómo se ve, no de lo que se simula.

Costo en Chromium sin GPU: dibujar un cuadro cuesta lo mismo; armar un bloque de suelo nuevo, entre 15 y 60 % más. Se hace uno por cuadro y queda en memoria. En calidad baja no hay fuego ni humo.
