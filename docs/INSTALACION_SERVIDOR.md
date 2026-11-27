# Instalación en servidor

## Arquitectura recomendada

Instale el backend en un servidor Windows con conectividad de red a SQL Server de CONTPAQi y salida a internet para Loyverse. La API escucha únicamente en `127.0.0.1:4000`, no sirve los sitios web y está pensada para ejecutarse detrás de IIS con proxy inverso o de Nginx.

Publique dos sitios HTTPS independientes:

- `admin.empresa.mx` sirve los archivos de `frontend/dist`.
- `colaborador.empresa.mx` sirve los archivos de `portal/dist`.
- En ambos sitios, el proxy envía `/api/*` a `http://127.0.0.1:4000/api/*`.

Los portales llaman a `/api` en su mismo origen por defecto. Mantenga el portal en un hostname propio: su service worker tiene alcance `/` y no debe cubrir el sitio administrativo. Exponga al exterior solo HTTPS; no publique el puerto 4000 directamente.

## Requisitos

- Node.js `22.5.0` o posterior por el módulo integrado `node:sqlite`; utilice una línea LTS con soporte vigente.
- Un único proceso de la API usando la base SQLite. No despliegue varias réplicas apuntando al mismo archivo: el scheduler se ejecutaría varias veces y SQLite no es una base compartida entre instancias.
- Carpeta persistente para `APP_DB_PATH`, con permiso de lectura y escritura para la cuenta de servicio.
- Certificado HTTPS válido, DNS para ambos sitios y reglas de proxy/rewrite con fallback de SPA a `index.html`.
- Salida HTTPS hacia la API de Loyverse y conectividad TCP desde el servidor a SQL Server (puerto configurado, normalmente 1433).

## Preparar el backend

1. Copie el proyecto al servidor y cree `.env` a partir de `.env.example`.
2. Configure `NODE_ENV=production`, `PORT=4000`, `APP_DB_PATH` con una ruta persistente absoluta y `CORS_ORIGIN` con los orígenes HTTPS de los sitios.
3. Sustituya los valores de ejemplo por secretos propios:
   - `JWT_SECRET`: valor aleatorio de al menos 32 caracteres.
   - `ENCRYPTION_KEY`: 64 caracteres hexadecimales (32 bytes); genérelo con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` y guárdelo de forma segura.
   - `DEFAULT_ADMIN_PASSWORD`: contraseña única de al menos 12 caracteres. No reutilice el valor de ejemplo.
4. Establezca `CONTPAQi_MOCK=false`. Mantenga `ENABLE_CONTPAQI_DIRECT_WRITE=false` hasta que la escritura en nómina se haya validado con una copia de la base y pruebas aprobadas.
5. Desde PowerShell, en `backend`, ejecute:

   ```powershell
   npm ci
   npm run seed
   npm start
   ```

   `npm run seed` crea el administrador inicial. Con `NODE_ENV=production` no crea el usuario de demostración `autorizador`; el administrador puede crear los demás usuarios desde el panel. El seed no se ejecuta al reiniciar la API y no restablece contraseñas existentes. Para un restablecimiento deliberado: `npm run seed -- --reset-passwords`.
6. Confirme `http://127.0.0.1:4000/api/health` desde el servidor y después registre `npm start` como servicio Windows (por ejemplo, mediante WinSW o NSSM), con directorio de trabajo `backend`, acceso al `.env`, reinicio automático y logs persistentes.

Deje `API_RESTART_ENABLED=false` hasta configurar y comprobar que el supervisor vuelve a iniciar la API después de cualquier salida normal del proceso. Después puede activarlo para habilitar **Reiniciar API** en Configuración. El botón solicita un reinicio de la API, rechaza la operación si hay sincronización en curso y requiere una cuenta `admin`; no reinicia Windows ni SQL Server. Si la API está totalmente detenida o no responde, no puede recibir el botón: en ese caso se usa el administrador de servicios de Windows.

Los datos de conexión de Loyverse y CONTPAQi se capturan después desde **Configuración**. La contraseña SQL se cifra con `ENCRYPTION_KEY`; conserve esa clave y el archivo SQLite en respaldos protegidos. Si se pierde la clave, las credenciales cifradas no podrán recuperarse.

En producción, la API valida los secretos, los orígenes HTTPS y que el catálogo CONTPAQi simulado esté apagado; si falta algo, no inicia. Las cuentas portal que se creen automáticamente reciben una contraseña aleatoria individual que no se muestra. El administrador debe establecer una contraseña inicial individual desde Empleados antes de entregar el acceso al colaborador. Las nuevas contraseñas de producción requieren al menos 12 caracteres. En desarrollo se conservan los datos y contraseñas simulados para continuar las pruebas.

En Configuración, el panel **Estado del servicio** muestra si la API responde, la versión, la última prueba conocida de cada conexión, el estado de sincronización y eventos recientes clasificados como configuración/mapeo, autorización o conexión externa. Los resultados de Loyverse y CONTPAQi indican la última prueba guardada, no garantizan que el sistema externo siga disponible ahora. Si una lista no muestra resultados, primero revise sus filtros y periodos; la aplicación no puede inferir desde el servidor qué filtros eligió la persona.

Los inicios de sesión limitan a ocho intentos fallidos por identificador cada 15 minutos; al alcanzar el límite, ese identificador queda temporalmente bloqueado. La API también agrega cabeceras básicas de seguridad y oculta su cabecera de versión Express.

## Respaldo y recuperación de la base propia

La base de la app es el archivo indicado por `APP_DB_PATH`. Programe un respaldo diario y conserve varias copias fuera del disco del servidor, con acceso restringido. Para una copia manual segura, detenga temporalmente el servicio de la API, copie el archivo SQLite a una carpeta de respaldo con fecha, y vuelva a iniciar el servicio. Realice también respaldos protegidos de `ENCRYPTION_KEY`; no los guarde junto a la base en una carpeta abierta.

Para restaurar, detenga el servicio, conserve una copia del archivo actual, reemplace la base con el respaldo elegido y asegúrese de usar la misma `ENCRYPTION_KEY` con que se cifraron las credenciales guardadas. Inicie el servicio y verifique el acceso y la conexión. Practique esta restauración antes de la puesta en marcha.

## Publicar los sitios

En la raíz de cada interfaz:

```powershell
cd frontend
npm ci
npm run build

cd ..\portal
npm ci
npm run build
```

Publique el contenido de cada carpeta `dist` como sitio estático. Configure `/api` como proxy inverso a `127.0.0.1:4000` y `CORS_ORIGIN` con las direcciones HTTPS exactas. El servidor de desarrollo Vite (`npm run dev`) no se usa en producción.

## Requisitos para operar con datos reales

- En Loyverse: un API access token válido, el tipo de pago designado para descuento de nómina y un cliente por empleado cuyo `customer_code` coincida con el número/código de empleado usado en el sistema.
- En CONTPAQi: SQL Server accesible, usuario SQL con permisos de lectura para empleados, conceptos, periodos y movimientos; seleccionar el concepto de deducción y asignar un periodo abierto a cada corte en **Configuración**.
- La sincronización periódica funciona sin webhook. Si se desea notificación de Loyverse, configure `WEBHOOK_BASE_URL` con una URL pública HTTPS y registre el webhook desde el panel.
- Las cuentas se crean desde Empleados, por importación o al registrar una venta nueva. El empleado entra con número o correo registrado. Si olvidó su contraseña, hoy debe solicitar un restablecimiento a un administrador; no hay recuperación automática por correo.
- El portal colaborador es PWA en el build de producción. `npm run dev` desactiva el service worker; para instalación se requiere el sitio HTTPS y usar **Instalar aplicación** en Chrome/Edge o **Añadir a pantalla de inicio** en móvil. El shell estático se precarga; login, compras e historial necesitan red.

## Alcance de la integración de nómina

Actualmente, por defecto, una venta real se registra y se prepara como `pending_validation`; no se modifica automáticamente la base de Nóminas. La escritura directa en `NOM10008` es experimental y está deshabilitada. Para descontar automáticamente en nómina se requiere validar el flujo con la versión real de CONTPAQi, periodos, conceptos y empleados, hacer pruebas en una copia/ambiente controlado y aprobar explícitamente la activación. La instalación del servidor por sí sola no habilita esa escritura.

Antes de liberar: pruebe una venta real controlada, confirme empleado/importe/periodo, confirme cancelación y devolución, verifique el ciclo de reinicio del servicio y restaure un respaldo de prueba.
