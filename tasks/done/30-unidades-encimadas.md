# 30: Unidades encimadas en las peleas

Sigue a [29](./29-peleas-y-bajas.md). Los que atacaban a un mismo objetivo desde el mismo lado se paraban en el mismo punto: una pelea de 30 unidades se veía como 5.

## Hecho (07/12/2026)
- [x] **Cuánto ocupa cada unidad** (`r` en `game-data.json`, sacado del juego): infantería, arqueros y aldeanos 0,2 casillas desde el centro, caballería 0,25, la mayor parte del asedio 0,4 a 0,5.
- [x] **Un lugar para cada una** (`crowd.js`, `#takeSpot`): la que llega toma el lugar libre más cercano a donde se habría parado, dentro de su alcance, así que rodean al objetivo. Vale contra unidades y contra edificios. Si no hay lugar, espera atrás y vuelve a mirar cada 6 s. La que ya está parada solo se corre si tiene a otra encima.

Qué lugar toma cada una es estimado: el replay no lo dice.

### Medido
9 partidas, desde el minuto 15, unidades que atacan sin moverse:

| | Antes | Ahora |
|---|---|---|
| Con otra a menos de 0,1 casillas | 38,8 % | 0,4 % |
| Con otra a menos de 0,25 | 52,3 % | 1,5 % |

Lo que cuesta:
- Muertes a tiempo en 6 partidas: 86,1 % (antes 86,9 %).
- El motor tarda entre 8 y 20 % más, según la partida (3 medidas).

Visto en el visor (Chrome headless, `522846419`, minutos 47 y 54), no contra el juego.

## No se hizo
- Los edificios no ocupan lugar: se camina y a veces se pelea a través de ellos.
- Mientras caminan, las unidades se siguen cruzando entre sí.
- Los barcos no entran en la pelea automática, así que tampoco acá.
