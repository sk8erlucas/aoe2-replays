# 57 · Sonidos del juego

Pedido del 24/12/2026: que la música y los sonidos vengan prendidos; que los sonidos generales los oigan todos y los de un jugador solo se oigan con ese jugador elegido; sacar los sonidos del juego.

## Qué se oye y quién lo oye (`packages/viewer/src/sounds.js`)
Como en el juego, cada sonido tiene un alcance:

| Alcance | Sonidos | Cuándo suena en el visor |
|---|---|---|
| Todos (`all`) | Llegada a una edad, maravilla empezada, terminada o destruida, jugador que abandona | Siempre |
| Mapa (`map`) | Unidad que cae, edificio que se derrumba, conversión, golpes | Si pasa a la vista, del lado de la pantalla donde pasa |
| Jugador (`player`) | Unidad entrenada (su voz), edificio terminado, investigación, "bajo ataque" / "tu pueblo está bajo ataque", reliquia, compra y venta en el mercado; bengalas y tributos también para quienes los reciben | Solo con la vista de ese jugador elegida: su niebla o, si no hay niebla, la cámara que lo sigue (o la del que grabó) |

Todo es estimado, como el resto del motor:
- **Entrenamiento**: suena cuando el motor hace salir la unidad.
- **"Bajo ataque"**: es el primer golpe que recibe un jugador después de 25 s tranquilo (`UNDER_ATTACK_COOLDOWN_MS`), según las peleas del motor. Dice "pueblo" si el golpeado es un aldeano o un edificio.
- **Golpes**: siguen la misma regla con la que el render dibuja el ataque (`blowsBetween`), hasta 4 por cuadro y solo hasta x8.

Muertes que no suenan:
- Una unidad entrenada que las órdenes no vuelven a nombrar: el motor la deja caer al salir.
- Una base que nunca se empezó.
- Granjas, corrales y trampas de peces.

## La reproducción (`apps/web/src/lib/gameSounds.ts`, `SoundControl`)
- Web Audio, con los tres archivos decodificados una vez. Cada sonido se toma de su posición en el archivo, con su volumen (los avisos por encima de lo demás) y su paneo.
- Como mucho 14 a la vez. El mismo sonido no se repite en menos de 0,15 s: una muralla se levanta en tramos.
- Un salto de más de 2,5 s de juego entre dos cuadros es un salto en la línea de tiempo: no se reproduce lo que quedó en el medio.
- **Prendidos por defecto**, música y sonidos. Lo que se apaga queda guardado en el navegador (`viewer-music-on`, `viewer-sounds-on`, más los volúmenes; la música baja a 0,4 por defecto para no tapar los sonidos).
- Los navegadores no dejan sonar nada antes de un clic o una tecla. El primero, en general el de play, crea el `AudioContext` y destraba el elemento de la música (Safari pide que el `play()` se llame dentro del gesto). Antes de ese gesto no se baja nada de audio.
- **Probado en Chrome sin ventana** (con la política de "gesto requerido"), en una partida guardada:
  - Antes del clic no se bajó nada.
  - Con el clic en play, la música arrancó y se bajaron los tres archivos.
  - En 20 s, sin un jugador elegido, sonaron 2 sonidos del mapa. Con la niebla del jugador 1, 5: los mismos 2, sus dos casas terminadas y su aldeano entrenado.

## La extracción (`tools/music/bank.py`, `sounds.py`)
- **Qué evento suena**: el `.dat` trae el evento de Wwise de cada unidad (entrenar, su gráfico de ataque y su gráfico de muerte) y de cada edificio (terminar y derrumbarse). Son iguales para todas las civilizaciones.
- **Avisos de la interfaz**: salieron de calcular el hash FNV-1 de cada identificador del ejecutable y de `widgetui/*.json` y compararlo con los 1945 eventos de los bancos. Aparecieron `Play_Age_Up`, `Play_Technology_Researched`, `Play_Under_Attack` y otros.
- **Del evento al audio**: `bank.py` lee la sección HIRC (versión 172) y sigue Evento → Play → contenedor → `.wem`. La mayoría está en Wwise Vorbis y la decodifica vgmstream (ISC, aparte).
- **Resultado**: 142 eventos y 322 sonidos en `ui.m4a` (219 KB), `units.m4a` (768 KB) y `combat.m4a` (1,7 MB), más `sounds.json`. Registrados en `CREDITS.md`.

## Quedó para después
Ver [PENDIENTES](../PENDIENTES.md):
- Ambiente por terreno (los eventos `forest`, `plains`, `Ocean`... existen).
- Sonidos de trabajo de los aldeanos.
- Victoria y derrota: el replay no dice quién ganó.
