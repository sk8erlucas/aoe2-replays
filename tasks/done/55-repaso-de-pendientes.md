# 55 · Repaso de pendientes

Pedido del 24/12/2026: revisar todo lo pendiente, traer lo que estaba fuera de `main` y avanzar lo que se pueda sin decisiones tuyas.

## Ramas y pull requests
- Mergeados los dos de Dependabot que quedaban abiertos, con el CI en verde: #89 (`eslint-config-next` 16.5.3) y #88 (`@types/react` 19.3.4).
- Borradas las ramas remotas ya mergeadas (`claude/adoring-curie-hhev14`, la de `mediabunny`).
- El lockfile tenía `^16.5.3` para `eslint-config-next` y `package.json` la versión exacta: queda igual que `package.json`. `npm audit fix` (sin forzar) arregla dos avisos de dependencias de desarrollo (`minimatch`, bajo; `semver` 6, moderado).

## Hecho
- **Fixture 516585531** ([48](./48-fidelidad-visual.md)): el enlace de `fixtures/README.md` bajaba la copia del jugador 2. El grabador de la copia que esperan los tests es el jugador 8, perfil 5675276; con ese `profileId` baja un archivo idéntico byte a byte al local.
- **Datos del juego al día** (`tools/sprites/gamedata.py`): corrió el extractor que el plan [54](./54-asedio.md) esperaba. Ahora `game-data.json` trae cuántos proyectiles tira cada unidad (`shot.n`: los mangoneles y onagros, entre 5 y 10 piedras; antes se dibujaban siempre 5), el alcance mínimo de castillos, torres y muelles (1 casilla; el motor no lo usa todavía: para usarlo hay que aplicar Aspilleras, que lo saca) y, nuevo, el ataque y la recarga de los animales que pelean (jabalíes, elefantes; ver abajo). No cambia ninguna medición.
- **Atlas de edificios sin edad**: las páginas `b-*-other` (murallas, puertas, torres y maravillas de cada arquitectura juntas, ~23 MB decodificadas en Alta) se parten por tipo, y cada maravilla va en su página, porque solo se dibuja la de la civilización del jugador (`group_of` en `extract.py`).
- **Extractor**: la corrida completa fallaba al final, al escribir el manifiesto (algún diccionario mezcla claves numéricas y de texto y `sort_keys` no puede ordenarlas). Las claves se pasan a texto, como quedan en el JSON, antes de calcular la `generation`. Además, `extract.py` solo no alcanza: borra todos los `.webp` y lo que suman `motions.py`, `effects.py`, `cycles.py` y `techicons.py` hay que volver a correrlo después. Ahora está en el README del extractor.

## Probado y descartado
Mediciones en las 8 partidas de `fixtures/` con `tools/measure` (antes → después).

| | Antes | Mordisco del jabalí | Minas y arbustos como obstáculo |
|---|---|---|---|
| Bajas a tiempo | 87,8 % | 86,0 % | 86,8 % |
| Posición típica, min 0-10 / 40 en adelante (casillas) | 0,64 / 2,85 | 0,64 / 2,79 | 0,65 / 2,78 |
| Al recolectar, adentro de un edificio | 0,21 % | 0,20 % | 0,25 % |
| Error medio del stock, min 40 en adelante | 475 | 474 | 467 |

- **El daño del jabalí al aldeano que lo atrae**: el jabalí que alcanza al aldeano lo muerde con su ataque del juego (7 cuerpo a cuerpo cada 2 s). En el motor queda pegado al aldeano 18 s en promedio y hasta 89, porque los demás cazadores llegan tarde a bajarlo: casi todos los atrayentes terminaban con el 20 % de vida. Con un piso del 50 % da lo mismo: el problema no es cuánto pierde, sino que un aldeano herido pasa a ser candidato para las bajas que el juego contó y el motor no tuvo ("los que reciben golpes primero"), y muere él en lugar del soldado. Los datos del ataque quedan en `game-data.json` para cuando los cazadores lleguen a tiempo.
- **Minas y arbustos como obstáculo**: cada mina y arbusto ocupaba su casilla en el mapa de recorridos, con el costo de un edificio, hasta agotarse. La posición no mejora, empeoran las bajas a tiempo y hay más aldeanos adentro de un edificio al recolectar.
- **Armado del trabuquete**: el `.dat` no lo trae. La transformación (tarea 125 del trabuquete empacado) no tiene tiempo ni animación propia; sigue en 11,1 s, de la wiki.
- **Costo de reparar**: no se modeló. Cambia poco (el stock se corrige en cada `sync`) y no está confirmado cuánto cobra el juego.

## Prisma 8
Salió Prisma 8.0.1 el 22/12/2026: ya no usa `effect` y trae `mysql2` 3.26.1, así que con ella se van los dos `override`. Es una versión mayor con otra estructura del CLI; no se probó sin una base local (Docker no estaba corriendo). Queda en pendientes como plan aparte.
