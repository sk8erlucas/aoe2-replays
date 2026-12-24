# 58 · Ambiente, aldeanos trabajando y final de la partida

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

## Probado
- Tests de `sounds.js`: clasificación de suelos, mayoría en pantalla, ritmo del trabajo y finales.
- Chrome sin ventana, con la vista del jugador 1:
  - Se bajó `ambience.m4a`.
  - En 30 s sonaron 6 sonidos de ambiente distintos y 15 martillazos de aldeanos construyendo a la vista, además de los sonidos de antes.
