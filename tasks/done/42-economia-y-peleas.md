# 42: Economía del motor y peleas

Pedido de Lucas del 16/12/2026: avanzar los pendientes del motor del visor en dos temas, economía y peleas. Todo se midió con `tools/measure` sobre 11 partidas reales, antes y después.

## Economía
- [x] **Ritmo de recolección según mejoras y civilización**: cada aldeano junta con el ritmo, la carga y la velocidad del juego para ese jugador en ese momento (Hacha de doble filo, Carretilla, bonus de los francos en arbustos...). Los ritmos base se recalibraron contra los totales reales, porque los anteriores eran un promedio que ya incluía mejoras (`gatherRate`, `palette.js`).
- [x] **Costos con descuento** por civilización y por tecnología (`costAt`).
- [x] **Comercio**: las carretas y los barcos mercantes van y vienen entre el mercado ajeno y el propio más cercano, y dejan oro en cada vuelta. La fórmula de ese oro no está en los datos del juego: se ajustó contra los totales (`TRADE_GOLD`).
- [x] **Puntos de reunión que se perdían**: los que se ponían antes de conocer el ID del edificio se descartaban (cerca del 7 %). Por eso la mitad de las carretas quedaba quieta.
- [x] **Viajes a depositar que rodean edificios**, en vez de atravesarlos.
- [x] **El jabalí persigue al aldeano que le disparó**, hasta que cae, queda lejos o el aldeano entra a un edificio. Si el jugador retira al aldeano cuando ya está cerca (8 casillas), se toma como que disparó: el motor llega unos segundos tarde.

| | Antes | Ahora |
|---|---|---|
| Diferencia típica de recursos, min 0-10 | 23 | 21 |
| min 10-20 | 31 | 30 |
| min 20-30 | 66 | 57 |
| min 30-40 | 188 | 129 |
| min 40 en adelante | 423 | 239 |
| Error neto por jugador y minuto, min 40 en adelante | 460 | 76 |
| Aldeanos con carga dentro de un edificio | 1,16 % | 0,15 % |
| Clics sobre animales de caza a más de 4 casillas de donde los tenía el motor | 345 de 4409 | 132 de 4409 |

La diferencia de recursos es la de cada `sync` (cada pocos segundos o minutos), antes de corregirla con el total del juego: en pantalla el total siempre es el real. Se mide con `tools/measure/stock.mjs`. El motor tarda lo mismo que antes.

## Peleas
- [x] **Responder al que pega desde lejos**: un soldado golpeado por alguien que no ve va a buscarlo, salvo que tenga orden de no moverse.
- [x] **Altura**: 25 % más de daño desde arriba y 25 % menos desde abajo. Los bonus de altura de algunas civilizaciones no están.
- [x] **Puntería**: cuentan las mejoras que la cambian (Anillo de pulgar y las de algunas civilizaciones). Química ya contaba.
- [x] **Conversiones**: si una unidad empieza a recibir órdenes de un enemigo de su dueño, la convirtieron. Sigue con el jugador nuevo desde donde estaba y no cuenta como baja. Hay 4 casos en las 11 partidas. Si el dueño nuevo nunca la usa, el replay no lo dice. Los monjes convierten desde 9 casillas, no cuerpo a cuerpo.

| | Antes | Ahora |
|---|---|---|
| Bajas a tiempo | 86,8 % | 86,7 % |
| Tarde | 11,3 % | 11,3 % |
| Nunca | 1,8 % | 2,0 % |
| Posición típica, min 30-40 | 1,54 casillas | 1,49 |
| Posición típica, min 40 en adelante | 4,54 casillas | 4,90 |

**Los cambios de peleas no mejoran estos números.** Apagándolos de a uno, la diferencia queda en ±0,3 puntos, dentro del ruido. Quedan porque son reglas del juego y se ven mejor, no porque midan mejor. La posición pasado el minuto 40 empeoró un poco, y ya estaba así con los cambios de economía solos.

### Probado y descartado
- **Tiros que fallan contra quien camina hasta tener Balística**: con la mitad de aciertos (número estimado), las bajas a tiempo bajan de 86,7 % a 86,3 %.

### No se hizo
- **Juntarse antes de atacar**: los grupos en formación ya se juntan antes de salir ([38](./38-formaciones-colas-y-reliquias.md)). Para el resto no hay en el replay nada que diga que esperaron.
- **Daño del jabalí al aldeano**: con posiciones estimadas, casi todos los que lo atraen quedarían al borde de la muerte.
- **Soldados sin ID**: todo ID que recibe una orden ya está vinculado. Los que quedan sin ID son soldados a los que ninguna orden nombra, así que el replay no permite saber cuál es cuál.
