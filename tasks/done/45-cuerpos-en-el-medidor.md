# 45 · Cuerpos y escombros en el medidor

Revisión de pendientes del 21/12/2026. Punto de partida: "Posiciones", donde pasado el minuto 40 el motor parecía tener muchos menos objetos que el juego, sin explicación.

## Qué era
`count` y `position_sum` de `object_totals` incluyen lo que dejan los muertos: un cuerpo dura 300 s y los escombros de un edificio, 60 s (datos del juego, ver [29](./29-peleas-y-bajas.md)). `losses.js` ya lo usaba para contar bajas, pero `tools/measure/objects.mjs` comparaba solo unidades y edificios en pie. Gran parte del error que mostraba al final de las partidas era del medidor, no del motor.

Ahora suma los cuerpos (no los de barcos, que no dejan) y los escombros, donde cayeron. El motor no cambió.

## Medido
Desde el minuto 40, mediana por partida:

| Partida | Objetos, motor menos juego: antes | Ahora | Posición típica (casillas): antes | Ahora |
|---|---:|---:|---:|---:|
| 516586396 | −80 | −28 | 8,80 | 2,34 |
| 520532792 | −65 | −14 | 2,57 | 1,74 |
| 521966600 | −45 | −16 | 3,99 | 1,19 |
| 522164674 | −69 | −24 | 2,67 | 1,43 |
| 522363603 | −113 | −21 | 14,73 | 4,04 |
| 522595678 | −70 | −3 | 6,56 | 4,06 |
| 522846419 | −68 | −16 | 2,84 | 2,96 |
| 525175086 | −39 | −5 | 4,93 | 1,86 |
| 526764330 | −78 | −17 | 7,19 | 1,61 |
| 526965921 | −107 | −23 | 5,80 | 2,98 |

Los números de planes anteriores para el final de la partida no se comparan con los de ahora: hay que volver a medir la base con esta versión.

## Qué queda del faltante
- **Aldeanos descartados que sí existieron.** El motor saca a los aldeanos entrenados que ninguna orden nombra (`#dropUncommanded`) y a los que el stock estimado no podía pagar (`#dropUnaffordable`). En 525175086 el faltante coincide casi uno a uno: al jugador 6 le faltan 53 objetos en el minuto 33 y tiene 53 descartados; al 2, 43 en el minuto 35 y 44 descartados.
- **Objetos que no son unidades.** En 521966600, los objetos del jugador 4 pasan de 173 a 268 en menos de un minuto, sin bajas que lo expliquen, y después suben y bajan. Cada uno suma más de 2 en `shown` y el tipo medio es ~112. Sin identificar.

## Experimento que se descartó
Conservar a esos aldeanos cuando el conteo muestra un faltante sostenido en momentos tranquilos, sin pasar el límite de población. Se probó con todos los descartados y solo con los "sin recursos". La posición no se usa para decidir, así que sirve para validar:

| 525175086, desde el minuto 40 | Base | Todos | Solo "sin recursos" |
|---|---:|---:|---:|
| Error típico de cantidad | 27 | 15 | 15 |
| Posición típica (casillas) | 1,86 | 2,78 | 2,78 |

En las demás partidas la cantidad mejora poco o nada y la posición queda igual o apenas peor. Existieron, pero no donde el motor los deja. Antes de reintentarlo hay que saber dónde estaban: `type_sum` dice el oficio.
