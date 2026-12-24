# 59 · Interfaz más fiel al juego

Pedido: "que sea lo más fiel al juego posible", después de la interfaz con los gráficos del juego del [plan 58](./58-ambiente-trabajo-y-final.md).

## Qué quedó
- **Barra de recursos**, como la del juego:
  - Al lado de cada recurso, chico, cuántos aldeanos trabajan en él (`villagerJobsAt`, estimado).
  - Después de la población, los aldeanos ociosos con el ícono del juego (en amarillo si hay alguno).
  - La edad con su escudo del juego (arquitectura occidental) y el nombre.
  - Las partidas procesadas sin los totales del juego muestran los íconos con los aldeanos, sin la cantidad guardada.
- **Emblema de la civilización** del jugador elegido, tenue en el pergamino de abajo, como la marca de agua del panel de selección del juego.
  - Son los 62 de `widgetui/textures/ingame/emblems`, recortados a 120 px de alto, unos 20 KB cada uno; se baja solo el que hace falta.
  - El nombre de la civilización del replay se busca en `emblems.json` (`src/lib/emblems.ts`): tal cual, sin la "s" final (Berbers → `berber`), o con un alias (Hindustanis → `indians`).
- **El cursor del juego**, el guantelete (`resources/_common/cursors/default32x32.cur`, punta en 0, 0), sobre el mapa y el minimapa.
- **Modos del minimapa**, con el botón y los íconos del juego: terreno en color, en gris o sin terreno (`Renderer.minimapMode`). Se guarda en el navegador.
  - Va en el hueco de abajo a la derecha del marco; el panel lateral se pliega con la pestaña de su borde.

## Panel de selección
Pedido después: "el panel de selección como en el juego".
- **Clic en el mapa**: un clic sin arrastrar elige lo que hay debajo, igual que el cartel del mouse (`Renderer.pick`): una unidad, un edificio o una mina. Clic en el pasto, Esc o la × quitan la selección.
- **Marca en el suelo**: lo elegido queda marcado con el mismo anillo o contorno que lo que está bajo el mouse (`Renderer.selection`, `selectedAt`), aunque se mueva o pase el tiempo.
- **El panel**: va en el pergamino, a la derecha de los controles, como el panel de selección del juego.
  - Retrato con el ícono del juego. Clic en el retrato y la cámara va hasta ahí.
  - Vida en barra y en números.
  - Nombre y dueño.
  - Valores con los íconos del juego: ataque cuerpo a cuerpo o a distancia, las dos armaduras, alcance, velocidad y cuántos hay adentro.
  - Abajo, qué hace un aldeano (talando, minando, arreando…), caminando o quieto, o el avance de una obra y sus reliquias. En una mina, cuánto queda.
  - Si en ese momento no está en el mapa (todavía no salió, murió, entró a un edificio o la niebla no lo deja ver), queda atenuado con un aviso.
- **Los números**: `Replay.statsAt` da los del juego (`game-data.json`) con las investigaciones y los bonus de civilización del dueño en ese momento. Usa el mismo cálculo que las peleas, así que son estimados como ellas. La vida actual sale de `healthAt`.
- **Los íconos de unidades y edificios**: los saca `tools/sprites/uniticons.py` de `widgetui/textures/ingame/units` y `buildings`, por el `icon_id` del archivo de datos. Son 463 íconos para los 682 tipos que conoce el visor, unos 560 KB, y se bajan con la primera selección. El ícono del centro urbano es una pareja: es el archivo del propio juego para ese `icon_id`.
- **Los íconos de los valores**: salen de `widgetui/textures/ingame/staticons` (`ui/stats.webp`).

Todo sale de `tools/sprites/ui.py` y `uniticons.py`.

## Probado
- `npm test`, lint, typecheck y build.
- Chrome sin ventana, a 1400 × 900 y 390 × 844:
  - la barra con aldeanos por recurso, ociosos y escudo;
  - el emblema de los portugueses en el pergamino;
  - el minimapa en gris después de un clic;
  - con el script recorriendo el mapa con el mouse hasta encontrar algo y haciendo clic: un ganso (con su anillo en el suelo), un centro urbano (2400/2400, ataque a distancia 5, armaduras 3 y 5, alcance 6), una mina de oro (queda 800) y un aldeano arreando ovejas (25/25);
  - el clic en el retrato lleva la cámara y la deja libre.
- La calidad automática bajó a Media o Baja en estas pruebas. Con `main` pasa lo mismo, así que es la máquina cargada, no este cambio.
