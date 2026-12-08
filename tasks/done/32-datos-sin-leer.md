# 32: Datos del replay que no se leían

Pedido de Lucas del 08/12/2026: avanzar pendientes y ver si hay cosas del replay que no se leen y mejorarían la fidelidad.

Se revisaron byte a byte las operaciones, las acciones y los objetos del header de las 10 partidas de `fixtures/` (todas 68.9).

## Qué se encontró

| Dato | Qué es | Comprobación |
|---|---|---|
| Byte después del ID de cada objeto | Cuadro de su gráfico (`variant`) | Los valores van de 0 a la cantidad de cuadros del gráfico: abeto 25, roble 42, selva 69, oro 7 |
| Estado 7 de un objeto | Muerto | Vida 0, casi siempre encimado sobre un árbol vivo del mismo tipo |
| `BUILD`, bytes 24 y 25 | Cuál de los 3 dibujos tiene la casa | Solo 0, 1 y 2, repartidos parejo en 2217 casas; el gráfico tiene 3 cuadros |
| `VIEWLOCK` | Centro de la cámara de quien grabó | Empieza en su centro urbano en las 10; en `522846419`, 523 de sus 538 `MOVE` y `BUILD` caen a menos de 20 casillas |
| `UNGARRISON`, byte 16 | 3: sale una unidad; 4: sale y vuelve a trabajar | La próxima orden a esa unidad llega a los 4 s (3) o a los 31 s (4), típicamente |
| `SPECIAL` 1 y 2 | Plegar y desplegar trabuquetes | Los 145 casos, después de encolar uno. Cuál es cuál se deduce de que 1 viene con un destino |
| `SPECIAL` 8 | Depositar lo que llevan | Lo que llevan los objetos baja 14 en el intervalo típico; sin la orden sube 8 |
| `DE_107_A` | Aldeanos a refugiarse | Casi siempre sigue un `UNGARRISON` o un "volver al trabajo" a los pocos segundos |
| `DE_MULTI_GATHERPOINT` | Punto de reunión de varios edificios | Los IDs del final, tantos como dice el byte 12 |
| `id_sum` con un objeto más | ID del objeto nuevo | De los que después reciben órdenes, el 98,6 % las recibe del mismo jugador |

## Hecho
- [x] **Parser**: todo lo anterior en el contrato, con campos opcionales y sin subir `SCHEMA_VERSION`. El JSON comprimido crece un 17 %. `MATCH_PARSER_REVISION` 6: las partidas online guardadas se vuelven a bajar al abrirlas. Los replays subidos antes no lo pueden recuperar (no se guarda el archivo) y se ven como hasta ahora, salvo la salida de a una unidad, que ya tenía su dato.
- [x] **Nacimientos** (`births.js`): fechan los IDs, y la unidad sale de su edificio en ese momento. Lo que sigue en la cola se corre con ella.
- [x] **Motor**: unidades que salen de a una, refugio, punto de reunión sobre el propio edificio (los entrenados quedan adentro; 378 órdenes así en las 10 partidas) y de varios edificios a la vez. Una unidad guarecida que recibe una orden ya está afuera: antes quedaba invisible.
- [x] **Render**: el dibujo de cada objeto, acantilados, plantas, tocones y bengalas. Con niebla, las bengalas que recibió ese jugador.
- [x] **Cámara de quien grabó**, en el visor y en el video. Salta donde saltó la suya.
- [x] **Sprites**: `tools/sprites/gaia.py` actualiza solo los objetos del mapa y las casas (7 minutos; 11 MB más en el repo).

## Medido
`tools/measure/objects.mjs`, el motor de antes y el de ahora con los mismos JSON. Para los IDs, la mitad de los nacimientos no se le da al motor y se mide contra esos.

| | Antes | Ahora |
|---|---|---|
| IDs en la unidad que salió a menos de 10 s de su creación | 58,7 % | 88,9 % |
| Posición media, minutos 10 a 20 (casillas de error típico) | 0,81 | 0,73 |
| Posición media, minutos 20 a 30 | 0,96 | 0,99 |
| Posición media, minutos 30 a 40 | 1,50 | 1,48 |
| Posición media, desde el minuto 40 | 5,47 | 4,50 |
| Muertes a tiempo | 86,8 % | 87,5 % |
| Muertes que el motor nunca tiene | 2,8 % | 3,1 % |
| Aldeanos que llevan su carga, a través de un edificio | 0,92 % | 1,21 % |

Las unidades que atacan quietas suben un 52 % (de 41 776 a 63 615 muestras). Viene de los nacimientos: sin ellos vuelve a lo de antes. No hay un dato del juego para compararlo directamente; la posición media desde el minuto 40, que es donde más se pelea, mejora.

## Sin comprobar
- Que la dirección inicial de unidades y animales use el mismo orden que los cuadros del gráfico.
- Cuánto dura una bengala (8 s, estimado), y a qué edificios va cada aldeano que se refugia (el más cercano de los que admiten aldeanos).
- Seis minas de oro de `521966600` dicen tener 0 de oro y nadie las toca: se tratan como las demás.

Lo que sigue está en [`PENDIENTES.md`](../PENDIENTES.md).
