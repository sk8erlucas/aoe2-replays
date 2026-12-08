# 31: Edificios como obstáculos, % de victorias y partidas destacadas

Sigue a [30](./30-unidades-encimadas.md) y a [21](./21-recorridos-constructores-y-paneles.md) en el visor, y a [10](./10-seo-y-redes.md) en la web.

## Visor (08/12/2026)
- [x] **Los edificios ocupan lugar** (`pathing.js`, `#updateObstacles`): las unidades los rodean desde que empieza la obra hasta que caen. Las granjas se pisan. De un centro urbano terminado solo bloquea un cuarto, como en el juego (dato del `.dat`).
- [x] **Puertas**: abren solo para el bando del dueño (una grilla por bando).
- [x] **Acantilados**, con el tamaño que tienen en el juego (`solid` en `game-data.json`).
- [x] **Árboles talados** abren paso, y el suelo de selva sin árboles ya no cuenta como bosque (en `522595678`, 20 000 de 46 000 casillas).
- [x] Quien estaba parado donde empieza una obra se corre, y las unidades entrenadas no aparecen dentro del edificio de al lado.
- [x] Para atacar, construir o reparar, las unidades se paran contra el lado del edificio (antes, en un círculo que entraba en las esquinas).

Cruzar un edificio cuesta 30 casillas en vez de estar prohibido (estimado): cuándo cae una muralla es una estimación, y un ejército que ya entró no puede quedar afuera.

### Medido
10 partidas, con `tools/measure/objects.mjs` (mide esto desde ahora):

| | Antes | Ahora |
|---|---|---|
| Unidades quietas adentro de un edificio | 8,85 % | 0,55 % |
| Unidades caminando a través de uno | 12,68 % | 0,67 % |
| Aldeanos que llevan su carga, a través de uno | 1,07 % | 0,93 % |
| Muertes a tiempo | 87,0 % | 86,7 % |

El motor tarda entre un 6 % menos y un 27 % más según la partida (4 medidas; la peor, de 7,5 a 9,5 s).

### No se hizo
- Los viajes a depositar (`#tripAt`) siguen en línea recta.
- De una puerta en diagonal solo bloquea el medio, sin los postes.
- Las minas y los arbustos de comida no bloquean.
- Los acantilados se probaron con una sola partida (`519012025`), sin compararlos con el juego.

## Web (08/12/2026)
- [x] **Resultados guardados** (`matches.results`, migración `match_results`): quién ganó y su ELO, de aoe2companion, al bajar la partida o al abrirla; si faltaba algún dato, se completa al volver a abrirla. Las ya guardadas lo toman la próxima vez que alguien las abre.
- [x] **% de victorias** en `/civs`, `/civs/<civ>` y `/maps/<mapa>`: solo partidas con resultado y la civilización en un solo bando; con menos de 5 no se muestra.
- [x] **Partidas destacadas** en la portada: las 6 de mayor ELO promedio entre las últimas 500 guardadas, desde 1500, de 10 minutos o más y con el ELO de todos. Sin nombres de jugadores. Con menos de 3 no aparece la sección.
