# Nuevo Amanecer — Integración Loyverse + CONTPAQi Nóminas

Aplicación independiente (Windows) que sincroniza compras de empleados en **Loyverse POS** y las registra como **deducciones de nómina** asociadas al comprador (`customer_code` ↔ `CodigoEmpleado`), nunca al cajero.

## Requisitos

- Node.js 22.5+ (incluye `node:sqlite`; para producción, use una versión LTS con soporte vigente)
- Acceso de red a la API de Loyverse
- SQL Server con la base de la empresa de CONTPAQi Nóminas (para consultas)

La BD propia se guarda en `backend/data/app.sqlite` (configurable con `APP_DB_PATH` relativo al root del proyecto).

## Instalación (Windows)

```powershell
cd "c:\Users\Melani\Proyectos_Montek\Nuevo amanecer"
copy .env.example .env

cd backend
npm install

cd ..\frontend
npm install
```

Si usa el Node portable del proyecto:

```powershell
$env:Path = "c:\Users\Melani\Proyectos_Montek\Nuevo amanecer\.tools\node;" + $env:Path
```

## Ejecución

Terminal 1 — API:

```powershell
cd backend
npm run seed
npm start
```

`npm run seed` crea los usuarios iniciales y el catálogo simulado. Ejecutarlo de nuevo no cambia las contraseñas existentes; para restablecerlas deliberadamente, use `npm run seed -- --reset-passwords`.

Terminal 2 — Panel admin:

```powershell
cd frontend
npm run dev
```

Terminal 3 — Portal PWA (empleados):

```powershell
cd portal
npm install
npm run dev
```

- Panel admin: http://localhost:5173  
- Portal PWA: http://localhost:5174  
- API: http://localhost:4000/api/health  

### Usuarios iniciales

| Usuario       | Contraseña     | Rol          |
|---------------|----------------|--------------|
| admin         | Admin123!      | admin        |
| autorizador   | Autoriza123!   | autorizador (solo desarrollo) |

En producción defina contraseñas únicas en `.env`. El usuario de desarrollo `autorizador` no se crea al ejecutar el seed con `NODE_ENV=production`; cree las cuentas de staff desde el panel.

### Portal del colaborador

Las cuentas del portal no se crean como usuarios demo al iniciar el sistema. Se crean desde **Empleados**, al importar clientes de Loyverse o al registrar la primera venta de un colaborador. Si la cuenta se crea automáticamente, la contraseña inicial se toma de `DEFAULT_PORTAL_PASSWORD` (por defecto `1234`); el colaborador puede cambiarla en **Perfil**.

El portal es instalable como PWA (Chrome/Edge → Instalar aplicación).

### Flujo Loyverse → usuario (prioridad actual)

1. En **Configuración** pegue el token Loyverse y pruebe conexión.
2. En Loyverse, el comprador debe ser un **cliente** con `customer_code` = código de empleado.
3. Al sincronizar (manual / automática / webhook), cada venta cobrada se registra en la cuenta portal de ese código (nunca en el cajero).
4. Si la cuenta portal no existe, se **auto-crea** con la contraseña inicial configurada (`DEFAULT_PORTAL_PASSWORD`, por defecto `1234`) y el correo de Loyverse, si está disponible.
5. El colaborador puede entrar con su número de empleado o correo registrado y cambiar su contraseña desde Perfil.
6. CONTPAQi es opcional: sin SQL Server la venta igual aparece en el portal como `pending_validation`.
7. Prueba local sin token: **Sincronizaciones → Simular venta Loyverse**.

## Configuración operativa

1. Inicie sesión como **admin**.
2. En **Configuración → Loyverse**: pegue el token de API, guarde, pruebe conexión y defina la frecuencia.
3. En **CONTPAQi / SQL Server**: servidor, instancia, usuario, contraseña y base de la empresa. Pruebe conexión y consulte empresas/BD.
4. Seleccione un **concepto de deducción** (`TipoConcepto = D` en `NOM10004`).
5. En **Configuración → Cortes y periodos de nómina**, asigne un **periodo abierto** (`NOM10002` con `Afectado = 0`) a cada corte. Por defecto, el primer corte abarca del día **9 al 20** y el segundo del **21 al 8 del mes siguiente**; ambos rangos y sus periodos CONTPAQi son editables.
6. Ejecute **Sincronizar ahora** o espere la sync automática.

Las listas de movimientos, gastos, empleados, reclamos y usuarios ofrecen exportación a PDF (mediante impresión del navegador) y Excel.

### Regla de identificación

- `customer_id` / `customer_code` del ticket = empleado comprador  
- `CodigoEmpleado` en CONTPAQi (`NOM10001`)  
- `employee_id` de Loyverse = cajero → **no se usa para deducir**

### Escritura en CONTPAQi

CONTPAQi no publica un API REST oficial de escritura de movimientos PDO. Por defecto:

- Se prepara el payload alineado a **NOM10008**
- El movimiento queda en estado **`pending_validation`**
- No se modifica la BD de Nóminas

Para habilitar el INSERT experimental (solo tras validación con su implementación):

```
ENABLE_CONTPAQI_DIRECT_WRITE=true
```

## Pruebas

```powershell
cd backend
npm test
```

Cubre importe cobrado, detección de devoluciones, idempotencia, cancelación con autorizador distinto y modo `prepared_only`.

## Documentación de endpoints

Ver [docs/API.md](docs/API.md).

Para preparar el despliegue en un servidor, consulte [docs/INSTALACION_SERVIDOR.md](docs/INSTALACION_SERVIDOR.md).

## Datos pendientes para pruebas reales

- Token de acceso Loyverse (API Access Token)
- Servidor/instancia SQL Server de CONTPAQi Nóminas
- Usuario/contraseña SQL con permiso de lectura (y escritura solo si activa el flag experimental)
- Nombre exacto de la base de datos de la empresa
- Concepto de deducción existente a utilizar
- Confirmación de los periodos abiertos que se asignarán a cada corte de nómina
- (Opcional) URL pública HTTPS para webhooks (`WEBHOOK_BASE_URL`)
