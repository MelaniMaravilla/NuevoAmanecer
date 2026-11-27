# API REST — Loyverse + CONTPAQi Nóminas

Base: `http://localhost:4000/api`  
Autenticación: `Authorization: Bearer <token>` salvo login y webhooks.

## Auth
- `POST /auth/login` `{ username, password }` → `{ token, user }`
- `GET /auth/me`

## Dashboard
- `GET /dashboard`

## Configuración (admin)
- `GET /config`
- `PUT /config/loyverse` `{ token?, syncMinutes? }`
- `POST /config/loyverse/test`
- `POST /config/loyverse/webhook`
- `PUT /config/contpaqi` servidor/usuario/BD/concepto
- `PUT /config/payroll-cuts` `{ cuts }` → configura los días de los dos cortes y el periodo CONTPAQi de cada uno
- `POST /config/contpaqi/test`
- `GET /config/contpaqi/databases`
- `GET /config/contpaqi/concepts` (TipoConcepto = D)
- `GET /config/contpaqi/periods` (Afectado = 0)
- `GET /config/contpaqi/period/validate?periodId=` (sin ID, valida los dos cortes configurados)

## Movimientos
- `GET /movements?from&to&employee&periodo&status&q`
- `GET /movements/:id`
- `POST /movements/:id/retry`

## Empleados
- `GET /employees/search?q=`
- `GET /employees/:code/history`

## Cancelaciones
- `GET /cancellations`
- `POST /cancellations` `{ movementId, reason }`
- `POST /cancellations/:id/decide` `{ approve, note? }`

## Sincronización
- `GET /sync/runs`
- `GET /sync/runs/:id`
- `POST /sync/run` `{ dateFrom?, dateTo? }`
- `POST /sync/simulate-sale` `{ customerCode, customerName?, amount, receiptNumber? }`
- `GET /sync/loyverse/customers?limit&code&cursor`

## Usuarios (admin)
- `GET /users`
- `POST /users`
- `PATCH /users/:id`

## Webhooks
- `POST /webhooks/loyverse` (sin JWT; proteger por red/túnel)

## Portal PWA (empleados / clientes Loyverse)
- `POST /portal/auth/login` `{ identifier, password }` (`identifier`: número de empleado o correo registrado)
- `GET /portal/auth/me`
- `POST /portal/auth/change-password` `{ currentPassword, newPassword }`
- `GET /portal/dashboard`
- `GET /portal/movements`
- `GET /portal/claims`
- `POST /portal/claims` `{ movementId?, receiptNumber?, amount?, reason, claimType? }`

## Admin portal
- `GET /admin/portal/accounts?q=`
- `POST /admin/portal/accounts`
- `PATCH /admin/portal/accounts/:id`
- `POST /admin/portal/accounts/:id/reset-password` `{ password }`
- `POST /admin/portal/accounts/from-loyverse`
- `GET /admin/portal/claims?status=`
- `POST /admin/portal/claims/:id/decide` `{ approve, note? }`

## Health
- `GET /health`
