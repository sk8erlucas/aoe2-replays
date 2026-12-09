# 36: GIF para compartir y órdenes que el motor no mostraba

Pedido de Lucas del 09/12/2026: avanzar pendientes. Se tomaron el GIF para redes (de [10](./10-seo-y-redes.md)) y las órdenes identificadas que el motor todavía no mostraba (de [32](./32-datos-sin-leer.md) y [33](./33-motor-rapido-y-ordenes.md)).

## GIF
- [x] **Exportar un fragmento como GIF**, en el mismo diálogo del video ("Tipo": video o GIF animado). Sin sonido, 10 cuadros por segundo, 360p o 480p, horizontal o vertical, con el mismo encuadre, niebla, panel, chat, puntaje y marca de agua que el video. Hasta 30 s de GIF; avisa pasados los 15 MB (lo que aceptan muchas redes).
- [x] **Sin dependencias nuevas**: [`gif.js`](../../packages/viewer/src/gif.js) es un codificador propio, sin DOM (se testea en Node con un decodificador aparte). Cada cuadro lleva su paleta de 255 colores (corte por la mediana sobre lo que cambió); lo que no cambió queda transparente y deja ver el cuadro anterior, y un cuadro sin nada nuevo solo alarga el anterior.
- [x] **Funciona sin WebCodecs**: en un navegador que no puede hacer video, el diálogo ofrece el GIF (antes decía que no se podía).
- [x] `video.js` comparte con el GIF la preparación del cuadro (`stage`) y el recorrido cuadro por cuadro (`eachFrame`); el texto del GIF se dibuja un poco más grande para su tamaño.

Medido en Chrome con `525175086` (minuto 10, cámara siguiendo la acción, bosque y pasto): 10 s de GIF pesan 8,3 MB a 360p y 14,7 MB a 480p con encuadre lejano, unos 0,36 bytes por píxel y cuadro; con la cámara quieta, unas centésimas. Codificar tarda 5 a 7 ms por cuadro de 640×360. La estimación del diálogo usa 0,4.

## Órdenes
| Orden | Antes | Ahora |
|---|---|---|
| `WALL` con Shift | La muralla nueva sacaba al aldeano de la anterior, que quedaba en cimientos | El aldeano termina lo que está construyendo (otra muralla o un edificio) y sigue con esta desde donde termina |
| `FORMATION` | Se ignoraba: todo grupo era una nube alrededor del punto | Un grupo de soldados con formación elegida llega en línea (cuerpo a cuerpo adelante, a distancia atrás), escalonada (el doble de separada), caja (los de distancia adentro) o flanco (dos mitades) |
| `DE_AUTOSCOUT` | El explorador se quedaba quieto | Explora en espiral alrededor de su comienzo, 10 casillas más afuera por vuelta, hasta 15 minutos o su próxima orden (estimado: el juego busca lo no explorado) |
| `GATE` | Se ignoraba | Traba y destraba la puerta: trabada, no abre ni para su bando. Se dibuja un candado chico encima |

- Las formaciones (IDs de aocref: 2 línea, 4 caja, 7 escalonada, 8 flanco) cuentan solo para mover, atacar moviéndose y patrullar. Cada fila mantiene el orden de izquierda a derecha en que estaban, para que no se crucen. El ancho de la línea (√(1,5 × soldados)) salió de medir: con √(3 × soldados) las muertes a tiempo bajaban. No se modela que el grupo camine a la velocidad del más lento.
- Las puertas construidas durante la partida no tenían ID: un `GATE` sobre un ID desconocido se aplica a la puerta del jugador colocada cuando se creó ese ID (13 de 15 en los replays de `fixtures/`). Es una suposición y se guarda aparte (`gateGuess`): no le da ese ID al edificio, así que un ataque o un `DELETE` posterior no lo usa, y un clic después todavía puede decir cuál es.
- Trabar o destrabar cambia el mapa de caminos en ese momento, no en el próximo repaso de obstáculos (cada 2 s).
- Una muralla encolada que el jugador corta con otra orden también corta la anterior. Una muralla encolada sin lugar para ningún tramo no se coloca, y el aldeano sigue con lo que estaba haciendo.
- El explorador en automático camina por su cuenta (`auto`): una orden con Shift reemplaza lo que le queda de la vuelta, en vez de esperar a que termine. `FORMATION` y `DE_AUTOSCOUT` también cuentan como primera señal de un soldado al vincular IDs (`#planIds`).

## Medido
Con `tools/measure/objects.mjs` sobre los 10 replays de `fixtures/`, antes y después:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 87,1 % | 87,1 % |
| Muertes que no llegan | 2,8 % | 3,0 % |
| Posición pasado el minuto 40 (típica) | 4,58 casillas | 4,54 casillas |
| Tramos de muralla que quedan en cimientos o a medio hacer | 743 de 1524 (48,8 %) | 646 de 1522 (42,4 %) |

Las muertes y posiciones se mueven dentro del ruido de una corrida a otra (±0,5 %). En la cuenta de objetos del juego los cimientos ya contaban, así que las murallas terminadas no cambian esa medición; se ven en el visor.

## Quedó para después
- Que el grupo en formación camine junto, a la velocidad del más lento.
- Probar el diálogo dentro de la web (se probó `recordGif` en Chrome, fuera de la web: Docker no estaba corriendo).
