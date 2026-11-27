# Nuevo Amanecer — resumen tipo presentación

## Qué es

Sistema que conecta el **punto de venta (Loyverse)** con la **nómina (CONTPAQi)** y un **portal del colaborador**, para registrar el gasto que se descontará del sueldo, con autorizaciones y trazabilidad.

---

## Problema que resuelve

1. El colaborador compra en el POS eligiendo un tipo de pago especial (ej. «Descuento nómina»).
2. El sistema reconoce esa venta, la asocia al empleado y prepara el descuento en nómina.
3. El colaborador ve el gasto acumulado en el portal; RRHH/admin gestiona cuentas, cancelaciones y reclamos.

---

## Flujo principal

```mermaid
flowchart LR
  Loyverse[Loyverse_POS] -->|venta con tipo de pago| Sync[Sincronizacion]
  Sync -->|movimiento| App[Nuevo_Amanecer]
  App -->|prepara descuento| Contpaqi[CONTPAQi_Nomina]
  App -->|gasto y historial| Portal[Portal_Colaborador]
  Admin[Panel_Admin] -->|cuentas_auth_config| App
```

1. **Configuración**: se conecta Loyverse y CONTPAQi; se eligen el tipo de pago y el concepto de descuento. Se configuran dos cortes editables (por defecto, del 9 al 20 y del 21 al 8) y se asigna un periodo abierto de CONTPAQi a cada uno.
2. **Venta en caja**: solo si el cobro usa ese tipo de pago, genera rebaja; efectivo/tarjeta no.
3. **Actualización**: el sistema revisa ventas (cada X minutos o manual) y crea movimientos.
4. **Nómina**: el descuento queda preparado / pendiente de validación según la configuración de escritura.
5. **Portal**: el colaborador consulta gasto acumulado e historial; puede reclamar una compra.
6. **Gobierno**: gastos por empleado, cancelaciones con doble autorización, reclamos y usuarios por rol.

---

## Dos caras del producto

### Panel administrativo

| Módulo | Para qué sirve |
|--------|----------------|
| **Inicio** | Vista general del estado operativo |
| **Movimientos** | Ventas/descuentos detectados: folios, montos, estados |
| **Gastos** | Gasto acumulado por persona; filtros por depto/puesto; correo y estado de cuenta |
| **Reclamos** | Cuando el colaborador no reconoce una compra |
| **Cancelaciones** | Pedir revertir un descuento; otro usuario autoriza |
| **Actualizaciones** | Historial de sincronizaciones con Loyverse |
| **Empleados** | Buscar colaborador y ver historial |
| **Configuración** | Loyverse + CONTPAQi + tipo de pago + concepto + cortes y periodos por corte |
| **Usuarios** | Accesos del staff (admin / autorizador) |

### Portal del colaborador

- Login con número de empleado o correo + contraseña
- Gasto acumulado descontable de nómina
- Historial de compras/descuentos
- Enviar reclamo
- Cambio de contraseña / perfil

---

## Reglas de negocio clave (en lenguaje simple)

- **Solo un tipo de pago** dispara el descuento a nómina.
- Las compras activas del colaborador se acumulan como gasto descontable de nómina.
- **Cancelar o revertir** requiere autorización de alguien distinto a quien lo pidió.
- Departamento y puesto vienen de **CONTPAQi** para agrupar y filtrar colaboradores.
- Secretos (tokens, contraseñas SQL) se guardan cifrados; la UI evita jerga técnica.

---

## Roles

- **Admin**: configura todo, opera sincronizaciones y movimientos, consulta gasto acumulado, gestiona usuarios y puede solicitar cancelaciones.
- **Autorizador**: consulta y aprueba cancelaciones y reclamos.
- **Colaborador**: solo su portal.

---

## Frase de cierre para presentar

> *«Nuevo Amanecer convierte la compra en cafetería en un descuento de nómina controlado: la caja cobra, el sistema registra, nómina descuenta y el colaborador siempre ve su gasto acumulado.»*
