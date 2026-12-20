# Publicación gratuita y seguridad

La publicación propuesta usa:

- **Cloudflare Pages** para el frontend, con una dirección `*.pages.dev` y HTTPS, o **Workers** si Pages no está disponible en el panel, con una dirección `*.workers.dev`.
- **Render** para la API, con una dirección `*.onrender.com` y plan gratuito.
- **Neon** para PostgreSQL y **Cloudflare R2** para evidencias privadas.

Los planes gratuitos tienen límites y pueden cambiar. El servicio gratuito de Render puede suspenderse cuando no se usa; la primera solicitud después de una pausa puede demorar. No es un SLA para un servicio público crítico.

La dirección será un subdominio gratuito `*.pages.dev` o `*.workers.dev`, según la plataforma, si el nombre está disponible. No es un dominio `.com` propio ni queda reservado hasta que crees el proyecto en Cloudflare.

## 1. Subir el repositorio

Sube el proyecto a un repositorio privado de GitHub. No subas archivos `.env`, contraseñas, claves ni evidencias. El archivo `pnpm-lock.yaml` debe quedar incluido para que las plataformas puedan instalar las mismas dependencias.

## 2. Crear la base de datos

1. Crea un proyecto PostgreSQL en Neon.
2. Copia la cadena de conexión agrupada (pooled) con SSL (`sslmode=require`) y guárdala como secreto; no la publiques.
3. Conserva esa cadena para `DATABASE_URL` en Render, que usa la API.
4. Copia también la cadena directa (sin `-pooler` en el host), con SSL, y consérvala para `DIRECT_URL` en Render. Prisma necesita la conexión directa para ejecutar migraciones y adquirir su advisory lock.

## 3. Preparar evidencias privadas

1. Crea un bucket privado en Cloudflare R2; no habilites acceso público ni dominios públicos para el bucket.
2. Genera credenciales limitadas a ese bucket y anótalas en un gestor de contraseñas.
3. Guarda el endpoint, nombre del bucket, `Access Key ID` y `Secret Access Key`; Render los pedirá como variables secretas.
4. La API mantiene la autorización de cada denuncia antes de leer una imagen. No compartas enlaces públicos de R2.

## 4. Desplegar la API

1. Elige primero el nombre de tu sitio; luego usarás su URL pública completa como origen CORS en Render.
2. En Render, crea un **Blueprint** desde el repositorio y acepta la configuración de `render.yaml`.
3. Completa los campos `DATABASE_URL`, `DIRECT_URL`, `CORS_ORIGIN`, `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`. Render genera `JWT_SECRET` y `IP_HASH_SECRET`; conserva este último estable para que el límite por IP siga siendo consistente entre despliegues.
4. Para enviar confirmaciones de denuncias, configura además `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER` y `SMTP_PASSWORD` como secretos/variables de entorno. Usa las credenciales SMTP de un proveedor autorizado para enviar desde el dominio indicado en `SMTP_FROM`.
5. Crea un widget de **Cloudflare Turnstile** para el dominio de Pages/Workers y guarda su **secret key** como `TURNSTILE_SECRET_KEY` en Render. No la pongas en el frontend ni en el repositorio.
6. Despliega la API. Render genera el secreto JWT automáticamente.
7. Comprueba `https://<tu-api>.onrender.com/api/health`.
`CORS_ORIGIN` debe ser el origen HTTPS exacto de la web publicada (`*.pages.dev` o `*.workers.dev`), sin ruta final. Las migraciones y categorías iniciales se preparan al iniciar la API. Las sesiones anónimas están limitadas a 3 por IP en una ventana de 20 días; se eliminan al vencer si nunca crearon reportes. La creación de reportes está limitada a 5 por IP por hora. La API guarda HMAC de las IP, no las direcciones originales, y los elimina al vencer su ventana. En producción el seed no crea usuarios demo; mantén una sola instancia mientras uses este comando de arranque.

## 5. Desplegar el frontend

### Cloudflare Pages

En Cloudflare Pages, crea el proyecto con el nombre elegido, conecta el repositorio y configura:

- **Build command:** `pnpm install --frozen-lockfile --prod=false && pnpm --filter frontend build`
- **Build output directory:** `frontend/dist`
- **Variables de entorno de producción:** `VITE_API_URL=https://<tu-api>.onrender.com/api` y `VITE_TURNSTILE_SITE_KEY=<site key pública de Turnstile>`

Tras el primer despliegue, configura `CORS_ORIGIN` en Render con el origen real de Pages (`https://<nombre>.pages.dev`) o Workers (`https://<nombre>.<subdominio>.workers.dev`) y vuelve a desplegar la API. Pages aplica automáticamente el fallback SPA; en Workers el fallback está definido por Wrangler.

### Cloudflare Workers

Si el panel solo permite crear Workers, despliega el frontend estático como Worker con la configuración incluida en `frontend/wrangler.jsonc`:

- Conecta `Yarcer/Denuncias-publicas` desde **Workers & Pages → Create application → Worker → Connect to Git**.
- **Root directory:** `frontend`
- **Build command:** `pnpm install --frozen-lockfile --prod=false && pnpm build`
- **Deploy command:** `pnpm exec wrangler deploy`
- Agrega `VITE_API_URL=https://<tu-api>.onrender.com/api` en las variables de build del entorno **Production**.
- Agrega `VITE_TURNSTILE_SITE_KEY=<site key pública de Turnstile>` en las variables de build del entorno **Production**.

El Worker `denuncias-publicas` sirve el frontend compilado en `frontend/dist` y configura fallback SPA para las rutas de React. Si ya creaste un Worker con otro nombre, cambia `name` en `frontend/wrangler.jsonc` para que coincida.

Los builds de producción fallan deliberadamente si falta `VITE_API_URL` o `VITE_TURNSTILE_SITE_KEY`, o si la URL de API no es HTTPS y termina en `/api`.

### Configurar Turnstile

En Cloudflare, crea un widget Turnstile y agrega el hostname exacto de tu sitio publicado (por ejemplo, `<nombre>.pages.dev` o `<nombre>.<subdominio>.workers.dev`). Usa la site key pública como `VITE_TURNSTILE_SITE_KEY` en el build del frontend y la secret key únicamente como `TURNSTILE_SECRET_KEY` en Render. En desarrollo local no es necesario configurar claves: frontend y backend usan automáticamente las claves públicas de prueba oficiales de Turnstile. No uses claves de prueba en producción.

El desafío se solicita al crear una cuenta, entrar como visitante y enviar cada reporte. La API valida cada token con Cloudflare, verifica la acción esperada y en producción también el hostname; los tokens faltantes, inválidos, vencidos o no verificables no permiten completar la operación. No se aplica al inicio de sesión.

## Seguridad antes de recibir denuncias reales

- No uses las cuentas ni contraseñas de demostración en producción. Crea cuentas administrativas nuevas con contraseñas únicas.
- Antes de habilitar el servicio, un operador autorizado debe promover desde la consola SQL privada una cuenta previamente registrada a `SUPERADMINISTRADOR` y otra a `FUNCIONARIO_ADMINISTRADOR` (asignando también el organismo de esta última). Usa los roles válidos del enum y confirma que cada consulta afecta exactamente una fila. El superadministrador entra por `/superadmin/login` y revisa solicitudes; no crea cuentas desde el panel. El administrador de funcionario crea solicitudes para su organismo y el superadministrador las aprueba o rechaza.

  ```sql
  UPDATE "User" SET role = 'SUPERADMINISTRADOR'
  WHERE LOWER(email) = LOWER('superadmin@example.com') AND role = 'CIUDADANO';

  UPDATE "User" SET role = 'FUNCIONARIO_ADMINISTRADOR', "entityName" = 'Organismo'
  WHERE LOWER(email) = LOWER('funcionario-admin@example.com') AND role = 'CIUDADANO';
  ```
- Guarda credenciales solo en los paneles de los proveedores; nunca en el repositorio, código frontend o mensajes.
- Activa MFA en las cuentas de GitHub, Cloudflare, Render y Neon; limita quién administra el proyecto.
- Configura una política de privacidad, retención y eliminación de denuncias/evidencias, y confirma que el proveedor y la ubicación de datos cumplen los requisitos legales aplicables.
- Verifica copias de seguridad y recuperación de la base de datos antes de operar.
- El plan gratuito no garantiza disponibilidad ni soporte. No lo uses para emergencias o información cuya pérdida o exposición pueda poner a alguien en riesgo.

En producción la API rechaza secretos JWT débiles, orígenes CORS que no sean HTTPS, conexiones PostgreSQL sin SSL y almacenamiento de evidencias distinto de R2. En desarrollo local se conserva el almacenamiento en disco.
