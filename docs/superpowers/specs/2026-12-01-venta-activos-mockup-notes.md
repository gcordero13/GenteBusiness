# Venta de activos — notes from the user's mockup (v2, 2026-12-01)

Source: https://claude.ai/artifact/CDZa8CTEEux8iNoNGip9yp (version 1796140746-a090). Input for the Fase 2 spec; not a spec yet. Decisions already made by the user: only IT inventory equipment, sold to employees, payroll deduction, price = book value adjustable.

## Screens
- Separate module **"Venta de activos"** (after Inventario de TI). Title "Venta de activos a empleados"; subtitle "Equipos de la empresa que ya cumplieron su ciclo, ofrecidos a colaboradores con descuento por nómina."
- **Administración** tabs: Solicitudes (open publications with interested people), Publicar equipos (eligible assets), Ventas (all sales), Vista del catálogo. KPIs: Publicados ahora (+ solicitudes recibidas), Por aprobar, Vendidos en el año, Recuperado en el año (por descuento de nómina).
- **Colaborador** tabs: Catálogo (cards: photo, condition badge, model, "{categoría} · comprado en {año}", note, price, "hasta N cuotas de RD$ X", "Cierra {fecha}", "N interesados", **Me interesa** / "Solicitud enviada · N cuotas" + "Retirar mi solicitud"), Mis compras (Solicitudes abiertas "En espera"; Mis compras with sale state).
- Inventory asset drawer: **"Publicar para venta a empleados"** on eligible assets.

## Rules
- Eligible: Disponible, Archivado or Dañado; not assigned to a person or seat; not a SIM.
- New asset states: **Publicado en venta** (amber), **Vendido** (grey).
- Suggested price = max(book value, 10 % of cost), rounded to RD$100. Book value = straight line (same as Fase 1). Admin can edit the price (> 0).
- Suggested max cuotas: price < 2,000 → 1; < 5,000 → 3; else 6 (select 1–12; hidden policy said up to 6).
- Publication: price, condición (Muy bueno / Bueno / Con detalles), cierre de solicitudes (default today + 10), cuotas máx., nota para el colaborador. IDs PUB-####.
- Request: "Solicitar compra" modal — choose cuotas (default min(3, max)), shows payroll deduction per cuota and total, checkbox "Acepto las condiciones": "El equipo se vende en el estado en que se encuentra, sin garantía. Autorizo el descuento por nómina si me lo adjudican." Shows "Ya hay N interesados. Las solicitudes cierran el {fecha}."
- Award: admin "Adjudicar" a person, or **"Sortear entre N"** (random). Creates a sale VTA-#### "Pendiente de aprobación". Withdraw publication → asset back (mockup sends it to Archivado).
- Hidden policy (`POL`, not rendered): solo colaboradores activos con más de 3 meses; máximo un equipo por persona cada 12 meses; si hay varios interesados al cierre, sorteo; hasta 6 cuotas; se venden en el estado en que se encuentran, sin garantía.
- Sale states: Pendiente de aprobación (amber) → Aprobada · preparando equipo (blue) → Entregada · en descuento (green); Rechazada (grey; reopens the publication and drops that buyer). Only superusuario approves/rejects.
- Preparation checklist before delivery: Borrado seguro de datos (certificado generado); Retirar del dominio, Intune y antivirus; Quitar cuentas y licencias asignadas; Retirar SIM y accesorios no incluidos; Remover etiqueta de activo GSB. "Entregar y enviar descuento a RRHH" enabled when all are ticked → asset **Vendido**, history "Vendido a {comprador}".
- Acuse de venta "Acuse de venta de equipo a colaborador": parties (Colaborador comprador, Puesto, Departamento, Empresa, Vendedor, Forma de pago, Total), table (equipo, identificación, precio, cuota por nómina), conditions verbatim:
  1. "El equipo se vende en el estado en que se encuentra, sin garantía ni soporte técnico posterior por parte de {empresa}."
  2. "El Departamento de Tecnología certifica el borrado seguro de la información de la empresa antes de la entrega."
  3. "Autorizo el descuento por nómina de RD$ {t} en N cuota(s) de RD$ {t/N}, conforme a la legislación laboral vigente."
  4. "Si mi relación laboral termina antes de completar el pago, el saldo pendiente se descontará de mis prestaciones en la medida que la ley lo permita."
  5. "La propiedad del equipo se transfiere al aplicarse el primer descuento. Desde ese momento soy responsable de su uso y disposición final."
  Signatures: Autorizado por · Recursos Humanos; Entregado por · Tecnología; Colaborador comprador.

## Gaps to resolve in the Fase 2 spec
- Enforce the policy (tenure via contacts.hire_date, 1 per 12 months, auto-close at the closing date, sorteo at close) or keep manual award.
- HR approval in-app (the earlier answer said HR approves) vs superusuario approval in the mockup.
- Signature capture on the sale act (reuse Fase 1 acuse signing).
- Notifications: winner/losers at close, approvers, HR.
- Installment rounding: use one rule (last cuota absorbs the remainder) so cuotas add up to the total.
- Vendedor = the asset's company, not the buyer's.
- Withdraw publication returns the asset to its previous state.
