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

Todo sale de `tools/sprites/ui.py`.

## Probado
- `npm test`, lint, typecheck y build.
- Chrome sin ventana, a 1400 × 900 y 390 × 844:
  - la barra con aldeanos por recurso, ociosos y escudo;
  - el emblema de los portugueses en el pergamino;
  - el minimapa en gris después de un clic.
- La calidad automática bajó a Media o Baja en estas pruebas. Con `main` pasa lo mismo, así que es la máquina cargada, no este cambio.
