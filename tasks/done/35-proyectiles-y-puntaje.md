# 35: Proyectiles, puntaje sobre el mapa y pendientes del motor

Pedido de Lucas del 09/12/2026: que los proyectiles del asedio no sean todos una bolita negra (los mangoneles tiran piedras), mostrar el puntaje de cada jugador sobre el mapa como el juego (prendido por defecto y que se pueda ocultar), sumarlo al video con el promedio por equipo, y avanzar pendientes.

## Proyectiles
Qué tira cada unidad sale de su nombre (`SHOT_KINDS` en [`palette.js`](../../packages/viewer/src/palette.js)); lo que no está en la lista tira flechas. Solo se dibujan: el daño se calcula aparte.

| Quién | Qué | Cómo se ve |
|---|---|---|
| Mangonel, onagro, dromón | Piedra | Roca irregular que gira, con sombra en el suelo y una curva alta |
| Trabuquete (también el de tracción) | Roca grande | Igual, más grande, más alta y más lenta: tarda más que el tiempo entre disparos, así que puede haber dos en el aire |
| Escorpión, elefante balista, Lou Chuan, carro cohete | Virote | Una flecha más larga y gruesa, casi recta |
| Bombarda, Houfnice, galeón de cañones, torre de bombarda | Bala de cañón | Bola de hierro con estela de humo; fogonazo y humo donde sale |
| Arcabucero, jenízaro, conquistador, cañón de órgano, carro husita | Bala | Un trazo claro casi recto y muy rápido, con fogonazo |
| Galera y barco de fuego | Fuego | Bola naranja |

- [x] **Arietes y monjes ya no disparan**: son de clases "a distancia" (13 y 18), así que el visor les dibujaba bolitas o flechas. Ahora dispara solo lo que tiene alcance en los datos del juego.

## Puntaje
- [x] **Sobre el mapa**, abajo a la derecha como en el juego: nombre con su muestra de color y el total, por equipo. Los que abandonaron, tachados. Prendido por defecto; botón "Puntaje" o tecla P, y la elección queda en el navegador.
- [x] **Promedio por equipo** debajo de los jugadores de cada equipo de dos o más. Lucas recuerda que el juego muestra el promedio y no la suma; no se pudo confirmar en una fuente (Liquipedia y Fandom no dejan leer sus páginas de forma automática).
- [x] **En el video**: el mismo cuadro abajo a la derecha, sobre la marca de agua, con su casilla ("Puntaje") en el diálogo. Arranca como esté en el visor.

## Pendientes del motor
- [x] **Plegar y desplegar trabuquetes a pedido** (`SPECIAL` 1 y 2). Cuál es cuál sale de los replays: el 2 aparece en un trabuquete recién hecho que después quedó quieto 340 s (desplegar); el 1, justo después de un STOP y antes de moverse, o un rato después de atacar (plegar). Desplegado a pedido queda así hasta que se mueve o se lo pliega; plegado, hasta que vuelve a disparar. Plegarlo corta el ataque que tenía (deja de disparar y de hacer daño), y la orden también vale para un trabuquete recién entrenado que todavía no tenía su ID vinculado.
- [x] **El monje camina hasta el herido**: si no tiene a nadie a 4 casillas, va hasta el herido más cercano que ve (con su visión de los datos del juego), salvo que esté en "mantener posición" o "no atacar". No va a curar a los que están peleando: curarlos dejaba vivas a unidades que el juego cuenta como muertas.

## Medido
Con `tools/measure/objects.mjs` sobre los 10 replays de `fixtures/`, antes y después:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 87,4 % | 87,1 % |
| Muertes que no llegan | 2,8 % | 2,9 % |
| Posición pasado el minuto 40 (típica) | 4,61 casillas | 4,6 casillas |

La baja en muertes a tiempo es por los monjes que curan solos (con curar también a los que pelean era 86,6 %). Se dejó porque el juego lo hace; si molesta, se puede apagar.

## Quedó para después
- Cargas visibles en los aldeanos y puertas abiertas: necesitan sacar más gráficos con el extractor (con el juego instalado).
- Costo de reparar: cambiaría muy poco, porque el stock se corrige con los totales exactos del juego en cada `sync`.
