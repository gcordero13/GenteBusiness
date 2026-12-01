# Venta de activos — requisitos del usuario (2026-12-01)

Texto entregado por el usuario. Decisión posterior: **el portal es la fuente de verdad** (no la API de Snipe-IT); donde dice "Snipe-IT" se aplica al inventario del portal (estados "Publicado en venta" y "Vendido" en `inv_activos`). Complementa `2026-12-01-venta-activos-mockup-notes.md`. Se construye después de Incidentes y cobros.

## Módulo aparte "Venta de activos" (menú lateral)
Vender equipos SOLO a colaboradores activos, pago por descuento de nómina. Sin políticas de venta por ahora (antigüedad, límites por persona), pero con el código preparado para agregarlas.

## Vista colaborador (cualquier usuario activo)
- Catálogo en tarjetas: foto del modelo, condición (Muy bueno / Bueno / Con detalles), modelo, categoría y año de compra; nota de TI y precio; "hasta N cuotas de RD$ X" o "en un solo descuento"; fecha de cierre y número de interesados.
- "Me interesa": modal con cuotas de 1 hasta el máximo de ESE artículo y el monto por descuento; aceptar condiciones (se vende en el estado en que se encuentra, sin garantía; autoriza el descuento por nómina).
- Puede retirar su solicitud mientras la publicación esté abierta.
- "Mis compras": solicitudes abiertas y compras con su estado y el acta.

## Vista administración (TI)
- Publicar equipos: activos disponibles, archivados o dañados sin asignar. Por cada uno: precio (sugerido: valor en libros, o 10 % del costo si ya está depreciado; configurable), cuotas máximas 1–12 por artículo, condición, nota, fecha de cierre. Al publicar, el activo pasa a "Publicado en venta" (no se puede entregar).
- Solicitudes: cada publicación con sus interesados (nombre, departamento, fecha, cuotas elegidas). Cambiar el máximo de cuotas de una publicación abierta ajusta las solicitudes que lo superen y notifica a esos colaboradores. Acciones: Adjudicar, Sortear (aleatorio y auditable: guarda semilla, fecha y participantes), Retirar publicación (el activo vuelve a Archivado).
- Ventas: registro de todas las ventas con su estado.

## Flujo
1. Adjudicada → pendiente de aprobación. Solo un superusuario aprueba o rechaza (validado en el backend). Si se rechaza, la publicación se reabre sin ese colaborador.
2. Aprobada → checklist obligatorio: borrado seguro de datos (adjuntar certificado); retirar del dominio, Intune y antivirus; quitar cuentas y licencias; retirar SIM y accesorios; remover la etiqueta GSB.
3. Entregar: genera el "Acuse de venta de equipo a colaborador" en PDF (mismo diseño del acuse: datos del colaborador, equipo con identificadores, precio, cuotas y monto por cuota, condiciones y firmas de RRHH, Tecnología y colaborador); envía a RRHH la orden de descuento por nómina (monto, cuotas, colaborador); el activo queda Vendido con la venta en su historial.

## Notificaciones
- Colaborador: solicitud recibida, adjudicado o no adjudicado, aprobado, listo para retirar.
- TI: nuevas solicitudes y publicaciones que llegaron a la fecha de cierre.

## KPIs de administración
Publicados ahora y solicitudes recibidas; ventas por aprobar; vendidos en el año; monto recuperado.

## Calidad
Responsive y consistente; auditoría de cada acción; pruebas de cálculo de cuotas y del sorteo; datos de prueba separados; al terminar cada fase, decir qué probar.
