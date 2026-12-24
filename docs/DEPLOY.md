# Despliegue en Dokploy

El stack es `docker-compose.yml` (raíz del repo):

| Servicio | Qué hace | Expuesto |
|---|---|---|
| `parser` | Convierte replays a JSON (FastAPI, puerto 8000) | No, solo lo usa `web` |
| `migrate` | Aplica las migraciones de Prisma (`apps/web/scripts/migrate.mjs`) y termina | No |
| `web` | Next.js (puerto 3000) | Sí, por el dominio de Dokploy |

La base de datos no está en el compose: se crea aparte en Dokploy y se pasa por `DATABASE_URL`. Los archivos `.env` y `.env.*` se excluyen del contexto de Docker; usá **Environment** en Dokploy para inyectar las variables al ejecutar los contenedores.

## 1. Subir el código a GitHub
Crear un repo **privado** vacío (sin README) en GitHub y, desde la carpeta del proyecto:

```sh
git remote add origin git@github.com:<tu-usuario>/aoe2-replays.git   # o la URL https
git push -u origin main
```

## 2. Base de datos en Dokploy
1. En el proyecto de Dokploy: **Create Service → Database → PostgreSQL** (versión 16 o 17).
2. Ponerle nombre, usuario, contraseña y base (por ejemplo `aoe2replays`). Desplegarla.
3. Copiar la **Internal Connection URL**. Tiene esta forma:
   `postgresql://usuario:contraseña@<host-interno>:5432/aoe2replays`
   No hace falta exponerla a internet.

## 3. La aplicación
1. **Create Service → Compose**.
2. Proveedor **GitHub** (conectar la cuenta si no está), repo `aoe2-replays`, rama `main`, **Compose Path** `./docker-compose.yml`.
3. Pestaña **Environment**: pegar las variables del punto 4.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e256d6c8a3eca214b957bf4388d96a9156d3f8c178a58a123e6ea8a97fae14cd -->

4. **Deploy**. El primer build tarda unos minutos.

El servicio `migrate` aplica el esquema antes de iniciar la web. La migración de revisiones también impide que un proceso anterior reemplace una partida ya guardada con una revisión mayor. Al actualizar desde la revisión 7, las partidas guardadas se intentan reprocesar al abrirlas para recuperar las que pudieron quedar marcadas por un error temporal; si el replay ya no está disponible, se sigue mostrando la copia guardada sin repetir la descarga para esa revisión.

La migración `match_refresh_identity` asigna una identidad a cada partida guardada. PostgreSQL reescribe y bloquea la tabla `matches` mientras la aplica; en una base grande, planificá el despliegue teniendo en cuenta ese tiempo.

<!-- /coderabbit-ai-generated:v1 -->
5. Pestaña **Domains → Add Domain**: servicio `web`, puerto `3000`, tu dominio, HTTPS con Let's Encrypt. Apuntar el DNS (registro A) a la IP del servidor.

## 4. Variables de entorno
```env
# Obligatorias
DATABASE_URL=postgresql://usuario:contraseña@host-interno:5432/aoe2replays
IP_HASH_SECRET=<generar con: openssl rand -hex 32>

# Opcionales (valor por defecto)
REPLAY_TTL_DAYS=30       # días hasta borrar un replay; 0 = nunca
MATCH_TTL_DAYS=90        # días que se guarda una partida online desde la última vez que alguien la abrió; 0 = siempre
UPLOADS_PER_HOUR=20      # subidas por IP por hora; 0 = sin límite
SEARCHES_PER_MINUTE=60   # búsquedas de jugadores por IP por minuto; 0 = sin límite
MATCH_IMPORTS_PER_HOUR=20          # partidas online descargadas de Microsoft por IP por hora; 0 = sin límite
MATCH_IMPORTS_PER_HOUR_GLOBAL=300  # lo mismo, para todo el sitio (reprocesar las guardadas usa hasta la mitad); 0 = sin límite
REGISTRATIONS_PER_HOUR=10           # cuentas creadas por IP; 0 = sin límite
HIDDEN_PROFILES=                    # perfiles ocultos a pedido del jugador (ids separados por comas): sin página, búsqueda, vista previa ni sitemap
LOGINS_PER_15_MINUTES=20            # intentos de login por IP y por email; 0 = sin límite
MAX_FOLLOWS=20                      # jugadores que puede seguir una cuenta
MAX_FAVORITES=500                   # favoritos y momentos guardados por cuenta
MAX_ACCOUNT_REPLAYS=200             # replays que guarda una cuenta (no vencen); 0 = sin límite
NOTIFICATION_CHECKS_PER_MINUTE=120  # chequeos de partidas nuevas de todo el sitio; 0 = sin límite
SITE_URL=https://aoe2replays.sitemaster.com.ar   # dirección pública: enlaces canónicos, vista previa en redes, sitemap
```
`PARSER_URL` no hace falta: el compose ya la apunta a `http://parser:8000`.

Para generar `IP_HASH_SECRET` sin `openssl`, en PowerShell:
```powershell
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
```

`web` y `parser` corren con el sistema de archivos de solo lectura, sin capacidades de Linux y con `healthcheck` (ver `docker-compose.yml`): si una función nueva necesita escribir en disco, agregar esa carpeta a `tmpfs`. `PARSER_WORKER_MEMORY_MB` (448) es el tope de memoria de cada proceso del parser; `PARSER_WORKERS` por ese número tiene que entrar en `mem_limit`.

**Límites por IP**: se usa la dirección que agrega Traefik; si es de Cloudflare, la del visitante que informa Cloudflare (`CF-Connecting-IP`). Con otro proxy o CDN adelante hay que agregarlo en `apps/web/src/lib/clientIp.ts`, o todos sus visitantes comparten los límites.

**País de las visitas** (`/stats`): lo manda Cloudflare en el encabezado `CF-IPCountry`. Viene activado; si no, se prende en el panel de Cloudflare, en **Network → IP Geolocation**. Solo se acepta si el pedido llegó por Cloudflare. Sin Cloudflare adelante, todos los visitantes cuentan como "Otros países".

## 5. Verificar
- `https://<tu-dominio>` muestra la página para subir replays.
- En **Logs** de `migrate` debería decir que aplicó las migraciones y terminar con código 0.
- Subir un replay: tiene que redirigir a `/r/<id>`. Desde otro navegador (o en modo incógnito), ese enlace tiene que decir "No encontramos este replay" hasta que lo hagas público.

## Si algo falla
| Síntoma | Causa probable |
|---|---|
| `network dokploy-network not found` | El compose usa la red de Dokploy; solo existe en el servidor de Dokploy. Para probarlo en otra máquina: `docker network create dokploy-network`. |
| `migrate` falla con error de conexión | `DATABASE_URL` mal copiada o la base no está desplegada. Usar la URL **interna**. |
| `set DATABASE_URL` / `set IP_HASH_SECRET` al desplegar | Falta esa variable en Environment. |
| El dominio da 404 o "Bad Gateway" | El dominio no está asociado al servicio `web` con puerto `3000`, o falta redeploy después de agregarlo. |
| "El servicio de parseo no responde" | El contenedor `parser` no arrancó: revisar sus logs. |
| En `/stats` todos los visitantes son "Otros países" | Cloudflare no manda `CF-IPCountry` (ver "País de las visitas"), o Traefik reemplaza la dirección de Cloudflare por la del visitante. Con menos de 5 visitantes por país, o menos de 3 en un mismo día, es lo esperado. |
| Subidas grandes fallan antes de llegar | Límite de tamaño del proxy; los replays rara vez pasan los 10 MB. |

Las imágenes de Docker todavía no se construyeron fuera de la máquina de desarrollo (allí falla por certificados SSL interceptados). El primer deploy es también la primera prueba real de los Dockerfiles: si falla el build, pasame el log.

## Backups
No hay un archivo de la aplicación para copiar: **todo lo que importa está en la base de PostgreSQL de Dokploy** (tablas `replays` y `matches`). Los contenedores `parser` y `web` no guardan nada.

| Qué | Dónde | ¿Backup? |
|---|---|---|
| Replays subidos y partidas | Base PostgreSQL de Dokploy | **Sí.** Los replays subidos no se pueden recuperar de otro lado (el `.aoe2record` no se guarda); las partidas online se pueden volver a bajar mientras Microsoft las tenga |
| `DATABASE_URL`, `IP_HASH_SECRET` y demás variables | Pestaña Environment de Dokploy | **Sí**, en un gestor de contraseñas. Si se pierde `IP_HASH_SECRET`, solo se reinician los límites por IP |
| Código, migraciones y sprites | GitHub | No hace falta |
| `fixtures/` y `apps/web/.env.local` | Solo en la máquina de desarrollo (fuera de git) | Opcional: los replays de prueba no se pueden regenerar |

Los enlaces de gestión siguen andando después de restaurar: el hash del token está en la base.

La tabla `visit_marks` (para contar a cada visitante una vez por día) también entra en el backup, pero sus hashes no sirven para reconocer a nadie: la clave está solo en la memoria de la web y nunca se guarda.

### Configurarlos en Dokploy
1. Crear un bucket S3 (o compatible) **privado** y agregarlo en `/dashboard/settings/destinations`.
2. En la base: pestaña **Backup**. Elegir el bucket, **Database Name** `aoe2replays`, **Schedule Cron** `0 4 * * *` (todos los días a las 4; la documentación no aclara la zona horaria) y un **Prefix** como `aoe2replays/`.
3. Probar con el botón **Test** y comprobar que el archivo aparece en el bucket.
4. Poner en el bucket una regla que borre los backups de más de 30 días. **Es un tema de privacidad**: un backup conserva los replays que el usuario borró o que expiraron, así que no conviene guardarlos más que la expiración (`REPLAY_TTL_DAYS`).

### Restaurar
Desde Dokploy: pestaña **Backup → Restore**, elegir bucket, archivo y base. Conviene ensayarlo sobre una base nueva, no sobre la de producción.

A mano (Dokploy guarda `pg_dump -Fc` comprimido con gzip):
```sh
pg_dump -d "$DATABASE_URL" -Fc --no-acl --no-owner | gzip > backup.dump.gz
gzip -dc backup.dump.gz | pg_restore -d "$DATABASE_URL_NUEVA" --no-acl --no-owner
```
Este formato se probó con la base local: filas y datos idénticos después de restaurar. Después de restaurar, las migraciones siguen al día porque el esquema `prisma` (la firma y el registro de migraciones) viaja en el backup. Un backup anterior a Prisma 8 trae `_prisma_migrations` en su lugar: al desplegar, `migrate` lo firma solo (ver "Actualizar a Prisma 8").

## Actualizar
Cada `git push` a `main` + **Deploy** en Dokploy (o activar el auto-deploy por webhook). Las migraciones nuevas se aplican solas antes de que arranque la web.

### Actualizar a Prisma 8 (una sola vez)
Prisma 8 reemplazó las migraciones de `apps/web/prisma/migrations` por una base (`apps/web/migrations/app/*_baseline`) y lleva el registro en el esquema `prisma` de la base, no en `_prisma_migrations`. El primer despliegue lo resuelve solo: si `migrate` encuentra una base de la versión anterior, comprueba que tenga aplicadas las 11 migraciones viejas (la última, `20261217130635_match_refresh_identity`), firma la base con el contrato actual (`prisma db sign`, no toca las tablas) y sigue. Si faltan migraciones, se detiene sin cambiar nada y pide desplegar antes la última versión con Prisma 7. La tabla `_prisma_migrations` queda como estaba; se puede borrar a mano cuando ya no haga falta volver atrás.

La web y `migrate` necesitan Node 22.18 o más nuevo (las imágenes `node:22-alpine` ya lo traen) y PostgreSQL 15 o más nuevo.
