# 34: Mapas de agua, tocones y escombros

Pedido de Lucas del 08/12/2026: avanzar pendientes y arreglar lo raro de los mapas de agua (partida 526507070, Graupel 4v4: barcos dibujados como milicias, pesqueros en tierra). También, que los tocones y los escombros no queden para siempre.

## Barcos
- [x] **Se veían como milicias**: casi todos los barcos del juego son un casco más las velas de la arquitectura de la civilización, y el extractor solo sacaba unidades de un solo gráfico. Sin gráfico propio, el visor usaba el de la milicia. Ahora se extraen el casco y las velas ([`ships.py`](../../tools/sprites/ships.py)), y un barco sin gráfico usa otro barco o una forma propia.
- [x] **En tierra**: un barco nunca sale del agua. También navega por bajos, hielo navegable, pantanos y playas, como en el juego. Mandado tierra adentro, llega a la orilla más cercana.
- [x] **IDs cruzados**: una orden a un barco podía quedar en un aldeano y al revés. Se cuenta si los clics de cada ID caen en agua o en tierra, y un ID de barco no se asigna a una unidad de tierra.
- [x] **Terrenos sin nombre** en `aocref` (110 a 133): la nieve de Graupel contaba como pasto y varios bosques como campo abierto. El motor los corrige también en los replays guardados.
- [x] **Transportes**, arietes y torres de asedio: quienes suben dejan de verse y bajan donde se pidió. Si el transporte está en otra isla, esperan a la vista hasta que llegue. Si el transporte se hunde, se pierden.
- [x] **Pesca**: pesqueros y aldeanos en la orilla, con viajes al muelle y peces que se agotan. Cuenta en los recursos y en el build order ("pesca").
- [x] **Peces** con el gráfico del juego.
- [x] **Barcos de demolición y petardos** estallan con su único golpe. No se modela el daño a lo que está alrededor.
- [x] **Los barcos pelean solos**. Las bajas contadas por el juego no los incluyen, así que ninguno se hunde mientras el motor no tenga más objetos de ese jugador que el juego. Por eso algunos quedan con la vida casi vacía.

## Tocones y escombros
Según el archivo de datos del juego:

| Qué | Cuánto queda |
|---|---|
| Tocón de un árbol talado | 180 s |
| Escombros de un edificio | 60 s |
| Restos de una granja | 180 s |
| Muelle | No deja nada |

- [x] Se van antes si se construye encima. Los tocones que ya trae el mapa son permanentes.
- [x] Un edificio puesto sobre árboles los saca: 78 en la partida de Graupel.

## De paso
- [x] **Comisión de los tributos**: 30 %, 20 % con Acuñación y 0 con Banca.
- [x] **Puntería 0** en los datos del juego es que pega siempre: los cañones de órgano no hacían daño.

## Medido
Barcos en tierra y unidades de tierra en el agua, en muestras de posición. Nomad no se usó para ajustar nada:

| | Antes | Ahora |
|---|---|---|
| Graupel 526507070: barcos en tierra | 2741 de 15450 | 0 de 14333 |
| Graupel: unidades de tierra en el agua | 2682 de 183814 | 5 de 183956 |
| Nomad 524507233: barcos en tierra | 1157 de 15273 | 0 de 16147 |
| Nomad: unidades de tierra en el agua | 1475 de 50967 | 6 de 51804 |

`tools/measure/objects.mjs` (posición media: casillas de error típico):

| | Las 2 de agua, antes | Ahora | Las 10 de siempre, antes | Ahora |
|---|---|---|---|---|
| IDs a menos de 10 s de su creación | 76,7 % | 81,7 % | 89,0 % | 90,1 % |
| Muertes a tiempo | 91,7 % | 93,2 % | 88,2 % | **87,4 %** |
| Muertes que el motor nunca tiene | 5,9 % | 3,8 % | 3,2 % | 2,8 % |
| Posición, minutos 10 a 20 | 1,57 | 1,28 | 0,71 | 0,69 |
| Posición, minutos 20 a 30 | 3,88 | 3,78 | 0,98 | **0,99** |
| Posición, minutos 30 a 40 | 3,82 | 3,31 | 1,47 | **1,50** |
| Posición, desde el minuto 40 | 5,78 | **6,56** | 4,48 | **4,61** |

En negrita, lo que empeoró. Desde el minuto 40, en agua, solo cuenta la de Graupel, y es por las peleas de barcos: sin ellas daba 5,83. Se dejaron porque antes los barcos se quedaban quietos frente al enemigo.

El motor tarda entre un 5 y un 10 % más: de 23 a 24 o 25 s entre las 10 partidas de siempre.

Estimado: la separación entre barcos de un grupo (1,6 veces la de tierra) y a qué distancia un transporte sube gente (6 casillas).

Lo que sigue está en [`PENDIENTES.md`](../PENDIENTES.md).
