# 54 · Asedio como en el juego

Pedido del 24/12/2026: que las armas de asedio se comporten como en el juego.

## Qué cambia
Antes el asedio quitaba vida a su objetivo de a poco, como un soldado, y los proyectiles eran un dibujo aparte. Ahora cada disparo existe (`#loose`), vuela y hace daño **donde cae y cuando cae** (`#landShots`); lo que se ve es lo que pega.

| Arma | Ahora |
|---|---|
| Mangonel y onagro | Golpean a todos los que están en el área, también a los propios. Solos no disparan con tropas propias en el medio; si se les ordena, sí. Se dibuja un puñado de piedras |
| Escorpión | La saeta atraviesa a los enemigos en línea; a los que no son el objetivo les hace la mitad |
| Trabuquete | Tarda 11,1 s en armarse y en desarmarse, y dispara desde sus 16 casillas. Armado usa su propia armadura |
| Cañones | Alcance completo |
| Ariete | Golpea contra la pared (antes se quedaba a unas 5 casillas). Cada infante adentro suma 0,05 de velocidad y 10 de ataque a edificios |
| Todas | Alcance mínimo: retroceden si el objetivo está demasiado cerca. Quien se corre del punto donde cae el tiro se salva |

Además, un edificio al que todavía le están pegando ya no se da por destruido a los 25 s de la última orden.

## De dónde salen los números
- Alcance mínimo (`min` en `game-data.json`): de los datos de aoe2techtree. El extractor ya lo saca del juego en la próxima corrida.
- Armado del trabuquete y bonus del ariete: wiki de la comunidad. Una guía da 8 s para el armado.
- **Estimados, sin confirmar**: la mitad de daño de la saeta (`PIERCED_SHARE`; una sola mención), las 5 piedras por tiro (`STONES`; el extractor traerá la cantidad real en `shot.n`), que no disparen solos con tropas propias en el área y cuánto hay que correrse para esquivar.
- El armado del trabuquete es un fundido entre sus dos gráficos: la animación del juego no está en los atlas.

## Mediciones
Promedio de 7 partidas (`tools/measure`), antes → después:

| | Antes | Después |
|---|---|---|
| Error en la cantidad de objetos | 6,64 | 6,56 |
| Error típico de posición (tiles) | 1,69 | 1,72 |
| Error medio del stock | 136,3 | 136,5 |
| Unidades rechazadas por falta de recursos | 443 | 453 |
| Bajas a tiempo (promedio por partida) | 81,0 % | 80,3 % |

Es decir: el asedio es más fiel de ver, pero los números globales no mejoraron. El motor tarda un 7 % más en la partida más pesada.

## Probado y descartado
- **Aldeanos parados después de una obra**: `type_sum` cambia con el oficio, pero hay una muestra cada 14 a 24 s y en ese rato nacen, mueren y cambian de oficio otros. No alcanza para saber qué hizo una cuadrilla, así que no se agregó ninguna regla.
- **Comida de las reliquias borgoñonas**: las fuentes dan 20 o 30 por minuto y la única partida con una (66.6) no permite distinguirlas.
