# 37: Formaciones al paso del más lento y aldeanos con su carga

Pedido de Lucas del 09/12/2026: avanzar pendientes. Se tomaron dos del motor y de los gráficos: que un grupo en formación camine junto (lo que quedó de [36](./36-gif-y-ordenes.md)) y las cargas visibles en los aldeanos.

## Formaciones
- [x] **Un grupo en formación camina a la velocidad del más lento**: cuando un jugador eligió formación (`FORMATION`) y mueve, ataca moviéndose o patrulla con ese grupo (`#formationSlots`), todos caminan hasta su lugar a la velocidad del momento del más lento (con las mejoras de su jugador). Antes la caballería llegaba primero y los infantes después.
- `Unit.moveTo` recibe un tope de velocidad opcional (`pace`). Vale solo para esa caminata: lo que cada uno haga solo después (pelear, perseguir) va a su velocidad.
- No se modela que el juego primero los junte en la forma y después los haga caminar: salen de donde están y cada uno va a su lugar.

## Aldeanos con su carga
- [x] **Gráfico del aldeano cargando** (`u_vil_<sexo>_<oficio>_carrywalkA`): leñadores, mineros de oro y de piedra (cada uno con su carga), recolectores, granjeros, cazadores, pastores. Los constructores no cargan nada. Se usa en el viaje al punto de depósito (`loaded` en el estado de la unidad); de vuelta, el de caminar con la herramienta.
- [x] [`villagers.py`](../../tools/sprites/villagers.py) actualiza solo los oficios de los aldeanos sobre lo que ya generó `extract.py`, como `ships.py` (4,5 min). `extract.py` arma lo mismo (`villager_keys`, `villagers_ok`), así que una corrida completa también los trae.
- Son 28 páginas nuevas (14 con su copia en `low/`), unos 2 MB en total. El navegador baja solo las que dibuja.
- [x] **Manifiesto y civilizaciones de la misma corrida** (revisión de CodeRabbit): renumerar los cuadros, como hacen estas actualizaciones parciales, dejaba al visor dibujar gráficos equivocados si bajaba un `civs/<id>.json` nuevo con el manifiesto viejo (un deploy durante la visita). Ahora todos llevan la misma `generation`; el visor la pide y descarta un archivo de otra. `write_manifest` escribe cada archivo entero y lo renombra, y `merge.py` no sigue sobre una carpeta mezclada (una corrida cortada).
- Los pescadores tienen el suyo, pero en el visor no salen a pescar desde la costa (se pesca en barco), así que quedó afuera.

## Medido
Con `tools/measure/objects.mjs` sobre los 10 replays de `fixtures/`, antes y después:

| | Antes | Ahora |
|---|---|---|
| Muertes a tiempo | 87,1 % | 86,8 % |
| Muertes que no llegan | 3,0 % | 3,4 % |
| Posición pasado el minuto 40 (típica) | 4,54 casillas | 4,48 casillas |

Dentro del ruido de una corrida a otra (±0,5 %): pocos jugadores eligen formación (el grupo ya viaja casi siempre con unidades de la misma velocidad).

## Revisado
- `override` de `effect`: Prisma 7.10.1 (la estable) sigue con `effect` 3.20.0, así que el override queda. La 8.0.0-rc.42 ya no depende de `effect`: se va a poder sacar cuando salga la 8.

## Quedó para después
- Juntar el grupo en la forma antes de salir.
- Probar el diálogo del GIF dentro de la web (ver [36](./36-gif-y-ordenes.md)).
