# 51 · Gráficos del juego para lo que dibujábamos nosotros

Cuarta tanda del pedido del 23/12/2026 ([48](./48-fidelidad-visual.md), [49](./49-reliquias-comercio-y-minimapa.md), [50](./50-unidades-separadas.md)), con el extractor corrido en una máquina con el juego.

## Qué se sumó a los atlas
[`tools/sprites/motions.py`](../../tools/sprites/motions.py), y también una corrida completa de `extract.py`:

| Qué | Dónde queda | De dónde sale |
|---|---|---|
| Caída (`fall`, `fallMs`) y cuerpo que se hunde (`body`), en 8 direcciones | `civs/<id>.json`, por unidad | gráfico de muerte y unidad muerta |
| Monje con reliquia | unidad 286 | la unidad del juego |
| Etapas de obra (`sites`), en los muros por forma | `civs/<id>.json`, por edificio | gráfico de construcción |
| Puerta abierta (`open`) | `civs/<id>.json`, por puerta | el archivo `_open_` de cada `_closed_` |
| Aleteo (`birds`) | `manifest.json` | animación de vuelo |

Son 18.900 cuadros más. Lo anterior no cambió: se comparó cada referencia con la corrida previa.

## En el visor
- Los cuerpos duran 30 s (`FALLEN_MS`), lo que tarda en hundirse el gráfico del juego; antes, 9 s estimados. No se pueden señalar con el cursor, y de lejos los puntos se van enseguida.
- Los barcos se hunden con el gráfico del juego.
- La obra muestra sus tres etapas hasta que el edificio está listo, como en el juego.
- Una puerta se abre si hay alguien de su equipo a menos de 1 casilla (`gateOpen`, distancia estimada) y no está trabada.
- El dibujo propio queda para lo que no tenga gráfico.

## Extractor
Guardaba todos los cuadros en memoria y con 8 GB de RAM se trababa. Ahora decodifica y empaqueta un grupo por vez, en hasta 3 procesos. `motions.py` tarda unos 25 minutos en esa máquina.

## Mediciones
- `objects.mjs` da idéntico en 526507070 y 522164674.
- Los atlas suman 44 MB en Alta; cada partida baja solo lo que muestra. En una pelea grande de 522164674, los gráficos ocupan 65 MB en memoria en Alta, 16 en Media y 14 en Baja.
- Sin probar en un celular real.
