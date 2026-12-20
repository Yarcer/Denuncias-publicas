# Denuncias Públicas

Una plataforma web pensada para que cualquier ciudadano pueda reportar problemas de su entorno y para que los organismos públicos encargados puedan recibirlos, priorizarlos y darles seguimiento de forma ordenada y transparente.

## ¿Qué es?

Denuncias Públicas conecta a la ciudadanía con las instituciones que deben resolver los problemas cotidianos: luminarias rotas, basura acumulada, baches, situaciones de riesgo, emergencias y mucho más. En lugar de que un reclamo se pierda entre llamadas y papeles, la plataforma lo registra, le asigna un identificador de seguimiento y lo deriva automáticamente al organismo que corresponde.

El sistema está dividido en tres grandes experiencias, según quién lo use:
 
- **Ciudadanía:** crea denuncias y sigue su estado.
- **Entes públicos:** reciben y gestionan las denuncias de su área.
- **Superadministración:** revisa las solicitudes de alta de funcionarios y consulta estadísticas.

## ¿Cómo funciona?

1. **El ciudadano ingresa** con su cuenta o como visitante mediante una sesión temporal.
2. **Completa el formulario** de denuncia con título, descripción y categoría.
3. **El sistema calcula una prioridad** según palabras de riesgo en el texto, y deriva la denuncia al organismo correspondiente.
4. **Recibe un identificador de seguimiento** en pantalla. Las personas con cuenta pueden optar por recibir una confirmación por email y notificaciones de estado para cada reporte, limitadas al momento de resolución si así lo eligen.
5. **El ente público** ve la denuncia en su bandeja, la toma o la asigna a un funcionario, y la mueve entre estados: `EN_REVISION`, `RESUELTO` o `RECHAZADO`.
6. **El ciudadano puede consultar** el avance de sus denuncias en cualquier momento.
7. **La administración** revisa el historial de cambios, aprueba altas de funcionarios y consulta estadísticas por fecha, estado, tipo, prioridad y evolución mensual.

## Perfiles de usuario

### Ciudadano o visitante
- Se registra o entra como visitante.
- Crea denuncias con prioridad automática.
- Consulta el estado de sus propios reportes.
- Puede conversar públicamente con los funcionarios asignados a sus reportes.
- Puede autorizar la ubicación aproximada de un reporte para el mapa público de la homepage; solo se mostrará mientras esté en `EN_PROCESO` y el permiso puede retirarse desde “Mis reportes”.
- El mapa agrupa los reportes en zonas circulares de aproximadamente 2 km y usa colores más intensos donde hay mayor concentración. Muestra una zona si contiene al menos un reporte autorizado, tanto con filtro como sin él. Permite filtrar por subcategoría, muestra el total de reportes actualmente resueltos y excluye categorías no habilitadas, incluida Convivencia; no muestra direcciones exactas ni datos personales.
- Recibe el identificador de seguimiento y, si corresponde, confirmación por correo.
- Al crear un reporte con una cuenta registrada, puede activar avisos por email para los cambios de estado o elegir recibirlos solo cuando el reporte se resuelva.
- Tiene accesos directos a emergencias, bomberos y asistencia médica.

### Ente público
- Accede con una cuenta institucional.
- Ve la bandeja de denuncias activas y filtra por estado.
- Toma denuncias o las asigna a funcionarios activos del mismo organismo.
- Actualiza el estado de cada caso.
- Responde a los comentarios públicos de los ciudadanos en la conversación del reporte.
- Su administrador puede solicitar el alta de nuevos funcionarios (sujeta a aprobación).

### Superadministrador
- Inicia sesión en su panel independiente desde `/superadmin/login`.
- Consulta estadísticas generales con distintos filtros y el resumen de cuentas institucionales.
- Revisa el historial de cambios.
- Aprueba o rechaza solicitudes de alta enviadas por un administrador de funcionario; no crea cuentas directamente.

## Un detalle sobre la derivación

Las denuncias se envían automáticamente a los organismos configurados —por ejemplo, una municipalidad, bomberos o policía— siempre que exista una cuenta institucional activa para ese organismo. Si no la hay, la denuncia queda sin asignar y disponible para la gestión institucional. Del mismo modo, la prioridad se calcula a partir de términos de riesgo en el título y la descripción, y las denuncias anónimas reciben prioridad baja por defecto.

## Estado actual

La plataforma incluye autenticación, registro de denuncias, evidencias privadas, cálculo de prioridad, derivación por organismo, comentarios públicos, gestión de estados e historial. El superadministrador puede gestionar categorías y revisar solicitudes de funcionarios.

## Sobre el proyecto

Es un proyecto en desarrollo activo, construido como una aplicación web con frontend y backend separados, base de datos relacional y despliegue previsto en servicios gratuitos. La guía de publicación y las medidas de seguridad recomendadas están documentadas en el repositorio.

## Desarrollo local para el equipo

En desarrollo, Cloudflare Turnstile usa automáticamente sus claves de desarrollo; no hace falta configurar claves ni un `.env` del frontend. Para producción, configura las claves reales en Cloudflare Pages/Workers y Render.

Requisitos: Node.js, pnpm y Docker Desktop. Desde la raíz del repositorio:

```powershell
pnpm install
docker compose up -d denuncias-postgres
pnpm --dir backend exec prisma migrate deploy
pnpm --dir backend db:seed
pnpm dev
```

Abrí `http://localhost:5173`. El backend usa `http://localhost:3000/api` y PostgreSQL se publica en el puerto local `5433`, según `docker-compose.yml`. Cada desarrollador necesita su propio `backend/.env` local con la configuración de su base de datos; ese archivo está ignorado por Git. No subas credenciales reales ni archivos `.env` al repositorio. Para producción, sigue [DEPLOYMENT.md](./DEPLOYMENT.md).