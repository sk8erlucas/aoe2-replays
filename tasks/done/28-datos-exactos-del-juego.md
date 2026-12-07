# 28: Datos exactos del juego en los `sync`, y murallas

Pedido de Lucas del 07/12/2026: se notan varios detalles distintos al juego; ¿se pueden mejorar las aproximaciones?

## Qué se encontró
Cada 6 a 40 s el replay trae un control (`sync`) con 11 números por jugador. Usábamos uno (el total de recursos). Los demás son sumas sobre los objetos del jugador, y `mgz` los marca como desconocidos. Se identificaron con jugadores que todavía no se movieron, donde se sabe qué objetos tienen:

| Valor | Qué es | Comprobación (`516585531`, jugador 3) |
|---|---|---|
| 2 | Suma de los tipos (el de un aldeano dice su oficio) | 9502, exacto |
| 3 | 2 por objeto dibujado (los cimientos no cuentan) | 26 con 13 objetos |
| 4 | Recursos en los objetos: animales, lo que llevan los aldeanos | 400 con 4 cerdos |
| 6 | Cantidad de objetos, con cimientos | 13, exacto |
| 7 | 100 × suma de (x + y) | 235 900, exacto |
| 10 | Suma de los IDs | 406 801, exacto |

Esto corrige lo que decía [20](./20-aldeanos-parados-y-visor.md): la cantidad sí sirve para contar, salvo en las peleas grandes, donde parece incluir cadáveres y proyectiles (pasa de 400 con 200 de población).

## Hecho (07/12/2026)
- [x] **Parser**: `object_totals` en el contrato (opcional, sin subir `SCHEMA_VERSION`). Como no se guarda el `.aoe2record`, un replay subido que no lo traiga no lo puede recuperar. `MATCH_PARSER_REVISION` no cambia: el visor todavía no lo lee.
- [x] **Medición**: `node tools/measure/objects.mjs <json>...` compara el motor con lo que contó el juego.
- [x] **Forma de las murallas** (`wallTiles`): un tramo recto y uno a 45°, primero el más largo (si empatan, la diagonal). Sale de los clics sobre tramos: cumple en 55 de 58 murallas, y las otras 3 tienen un solo clic de evidencia. Antes el motor repartía la pendiente y salía una escalera.
- [x] **Tramos que no existen**: el juego no pone muralla donde hay un recurso, un edificio o la misma muralla del jugador. La piedra sí va sobre la empalizada propia, y la reemplaza al terminarse (esto último, sin medir). Las murallas de otros jugadores no bloquean en los casos medidos.
- [x] **Media casilla corrida**: `WALL` trae casillas, no puntos. Los tramos construidos quedaban corridos respecto de puertas, árboles y murallas del mapa.
- [x] Una puerta recta reemplaza solo los tramos de su línea, y un clic entre dos tramos elige el más cercano.

### Medido
En 9 partidas. Murallas: intervalos donde lo único que apareció son tramos (lo dice la suma de tipos).

| | Antes | Ahora |
|---|---|---|
| Intervalos con la cantidad exacta de tramos | 22 de 43 | 38 de 43 |
| Tramos de más o de menos | 49 | 6 |

Cantidad de objetos, error típico del motor ya con el arreglo: 1 hasta el minuto 5, 2 hasta el 10, 3 hasta el 15 y 4 hasta el 25. Esto mide cuántos hay, no dónde están ni qué hacen.

Comparado a la vista con el visor en Chrome headless (`522846419`, minuto 14), no contra el juego.

Lo que sigue está en [`PENDIENTES.md`](../PENDIENTES.md).
