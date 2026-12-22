# 47 · Unidades que no caen y barra del visor

Pedido de Lucas del 22/12/2026: muchas unidades quedaban sin vida y no morían, siguiendo como si nada; mejorar la interfaz del visor en celular y escritorio (ocultar, expandir, ordenar) y que los botones de encendido y apagado se vean distintos cuando están prendidos.

## Unidades con la barra vacía
**Causa.** `#hit` no deja caer a una unidad que una orden posterior nombra (sigue viva: el juego la seleccionó), ni a una de un jugador que ya perdió todo lo que contó el juego en ese intervalo. En esos casos la dejaba con 1 punto de vida, y los enemigos le seguían pegando: barra vacía, unidad parada y golpes sin efecto, a veces durante minutos.

En las 8 partidas de `fixtures/` con `object_totals` se bloquearon unas 4400 muertes: 3991 por una orden posterior (2157 cayeron más tarde igual) y 392 por el conteo del juego.

**Ahora.** Una unidad que no puede caer todavía se queda con un 20 % de su vida (`SPARED_SHARE`), y durante 8 s (`SPARED_MS`) los enemigos la dejan y buscan a otro (`nearest`, el objetivo que seguían y quien les pegó de lejos). Una orden explícita de atacarla sigue valiendo: el golpe no le saca más. Cuando pasa la última orden que la nombra, puede caer como cualquiera.

| Barra con 5 % o menos, unidad en pie (8 partidas) | Antes | Ahora |
|---|---:|---:|
| Episodios de 5 s o más | 4170 | 111 |
| Episodios de 30 s o más | 3103 | 33 |
| Minutos-unidad en total | 11 387 | 181 |

Los que quedan son en su mayoría heridos que nadie siguió atacando (como en el juego, siguen con poca vida).

`tools/measure` casi sin cambios: muertes que muestran las órdenes a tiempo 87,2 % → 87,5 % (nunca 0,8 % → 1,2 %), posición pasado el minuto 40 2,86 → 2,92 casillas (p90 11,85 → 12,18), entre 10 y 30 minutos igual o mejor. Stock pasado el minuto 40: 238 → 241 típico.

## Barra del visor
- **Dos filas.** Arriba, siempre: reproducir, reloj, línea de tiempo, pantalla completa y el botón para plegar. Abajo, en grupos: velocidad y cámara; lo que se muestra sobre el mapa (Paneles, Chat, Puntaje); Ajustes, compartir momento y video; zoom, mapa completo, panel lateral y atajos.
- **Plegar.** El botón ▾/▴ oculta la segunda fila; queda guardado (`viewer-controls`). En celular arranca plegada y el mapa pasa de 60 a 68 % de la pantalla.
- **Ajustes.** Niebla, barras de vida, gráficos y música van en un panel que se abre hacia arriba. Siempre montado (oculto) para que cerrarlo no corte la música.
- **Panel lateral.** Se oculta con su botón o con `B` y el mapa toma todo el ancho; queda guardado (`viewer-sidebar`).
- **Encendido y apagado.** Todo botón con `aria-pressed` en la barra se ve en bronce cuando está prendido; los de mapa llevan además ✓ (prendido) u ○ (apagado), para no depender del color.
- En el visor insertado (`/embed/`) el enlace a la página queda en la primera fila, así se ve aunque la barra esté plegada.

Probado con capturas en Chromium sin ventana (1440×900 y 390×844) sobre una página temporal que cargaba una partida de `fixtures/`, borrada después.

## Qué queda
- Probar en un celular real (táctil, Safari).
