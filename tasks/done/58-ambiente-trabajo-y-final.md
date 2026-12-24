# 58 · Ambiente, aldeanos trabajando, final de la partida y jugador elegido

Pedido del 24/12/2026, después de mergear [57](./57-sonidos-del-juego.md): ambiente por terreno, los aldeanos trabajando y victoria o derrota para el jugador elegido.

## vgmstream instalado
- Quedó en `%LOCALAPPDATA%\Programs\vgmstream` (r2168) y en el PATH del usuario.
- `tools/music/sounds.py` lo toma del PATH; `--vgmstream` queda para otra ruta.
- Es una herramienta de desarrollo: no entra en el repo, en la web ni en Docker.

## Ambiente por terreno
- **Qué suena**: el juego trae un evento por tipo de suelo (`forest`, `plains`, `jungle`, `Ocean`, `lake`, `Desert`, `Snow`), cada uno con decenas de sonidos sueltos (pájaros, viento, olas). Se toman 6 de cada uno, cortados a 10 s, en `ambience.m4a` (1 MB a 32 kbps, el último en bajarse).
- **Cómo se elige** (`ambienceOf`, `ambienceAround` en `sounds.js`): el visor mira una grilla de 5 × 5 puntos de la pantalla y suena el suelo que más aparece.
  - Selva, bambú y bosque lluvioso van a `jungle`.
  - Nieve, hielo y bosque nevado, a `snow`.
  - Agua honda, agua y playa, a `ocean`; bajíos, a `lake`.
  - Arena y desierto, a `desert`. El resto, a `plains`.
- **Cuándo**: cada 3 a 8 s (al azar), como mucho dos a la vez y bajo. Lo oyen todos.

## Aldeanos trabajando
- **Qué suena**: hacha, pico, martillo (construir y reparar) y cuchillo (carnear un animal), con el sonido del gráfico de trabajo de cada oficio. Agricultores, recolectoras y pescadores no tienen sonido en el juego.
- **Cuándo** (`workBetween`): un golpe por vuelta del gráfico (1,5 s, el dato del juego), cada aldeano con su propio ritmo. Solo los que están a la vista y quietos trabajando; hasta 3 por cuadro y hasta x4.
- Cuándo cae cada golpe es una estimación nuestra.

## Victoria y derrota
- **El resultado** (`endingSounds`): el de la partida online (aoe2companion, el mismo que muestra la lista de jugadores) o, si no hay, lo que dicen los abandonos (`replay.winners`: un solo bando sin abandonar).
- **Cuándo**:
  - El que pierde lo oye al abandonar o, si no abandonó, al final de la grabación.
  - El que gana lo oye cuando abandona el último del otro bando, o al final.
- **Quién**: solo el jugador elegido (niebla o cámara). Sin resultado conocido no suena nada.

## Jugador elegido, cámara y barra de recursos
Pedido después:
- Que siempre haya un jugador elegido en la lista y que sus sonidos sean los que se oyen.
- Un botón aparte para la cámara.
- Arriba, como en el juego, sus recursos y su población.

Qué quedó:
- **Siempre uno elegido**: al tocar un jugador en la lista queda resaltado; las teclas 1 a 8 también lo eligen.
  - Arranca con el dueño de la partida: el del perfil desde el que se abrió (`?p=`), o el de `?bo=`.
  - Si no, el que la grabó: `recorded_by` o, en las partidas procesadas antes de tenerlo, el perfil del que se bajó el replay (`source_profile_id`, pasado en `MatchIntro.recorderProfileId`, salvo perfiles ocultos).
- **Sus cosas**:
  - La barra de arriba: recursos que contó el juego, población usada sobre el lugar que dan sus casas (`Replay.populationAt`, estimada) y edad.
  - Las investigaciones en curso.
  - Sus sonidos propios.
  - La cámara cuando sigue "al jugador".
  - Las partidas procesadas sin los totales del juego no muestran recursos (ni rayas).
- **Cámara**: tres botones, "Seguir a <jugador>", "Seguir la acción" y "Libre", en lugar de la lista.
  - Siguiendo al que grabó se usa su cámara real, si el archivo la trae.
  - Arrastrar el mapa la deja libre, como antes.
  - Con la cámara libre, elegir un jugador lleva a su pueblo, como hacía la lista.
- **Sonidos**: en configuración queda un interruptor, "Los de <jugador>". Apagado, solo se oye lo general.
- **Los sonidos del mapa respetan la niebla**: con la niebla de un jugador, lo que pasa donde él no ve no se oye (`Renderer.inSight`).
  - Las caídas, derrumbes y golpes nunca fueron "de todos": suenan donde se mira, de cualquier jugador, como en el juego.

## Probado
- Tests de `sounds.js`: clasificación de suelos, mayoría en pantalla, ritmo del trabajo y finales.
- Chrome sin ventana, eligiendo un jugador en la lista y pasando la cámara a "Seguir a…": queda resaltado, la barra muestra su población y su edad, y la cámara lo sigue.
- `populationAt`: en una partida de prueba de 45 min da 168/200; a los 10 min, 24/25.
- Chrome sin ventana, con la vista del jugador 1:
  - Se bajó `ambience.m4a`.
  - En 30 s sonaron 6 sonidos de ambiente distintos y 15 martillazos de aldeanos construyendo a la vista, además de los sonidos de antes.
