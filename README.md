# SimplyCount (privado)

Sistema contable multiempresa para pymes y grandes empresas.

## Stack
- Frontend y backend: Next.js + TypeScript (App Router)
- Base de datos y autenticación: Supabase (Postgres con Row Level Security)
- Autenticación de dos pasos (TOTP) vía Supabase Auth (MFA)
- Pagos de suscripción anual: Wompi

## Alcance
- Registro de clientes (cada cliente tiene su propia contabilidad, multiempresa)
- Plan de cuentas (PUC colombiano como plantilla)
- Partida doble: asientos con débitos y créditos que deben cuadrar
- Libro mayor y balance de prueba
- Estados financieros: resultados y balance general
- Suscripción anual con Wompi
- Seguridad: RLS por empresa, 2FA, auditoría de cambios, registro de sesiones

## Desarrollo
```bash
npm install
npm run dev
```

## Datos de demostración (para mostrar la app a clientes)
Crea dos empresas completas (comercial y de servicios) con siete meses de movimiento: ventas, cobros,
cartera por edades, deterioro de cartera, una factura castigada por empresa (con una recuperación), tesorería,
compras, nómina, impuestos, asientos y conciliación. Las fechas quedan al día.

1. En Supabase: Authentication › Users › Add user, con un correo solo para demos y "Auto Confirm User".
2. `npm run demo -- correo-del-demo@dominio.com` (genera `scripts/demo/salida/demo.sql`, que no se sube a GitHub).
3. `npx supabase@latest db query --remote -f scripts/demo/salida/demo.sql`, o pega el archivo en el SQL Editor.

Volver a correrlo recrea las dos empresas. Se detiene si ese usuario tiene empresas reales.

## Estado
- [ ] Repositorio remoto privado en GitHub (pendiente: reconectar GitHub)
- [ ] Proyecto Supabase creado
- [ ] Esquema de base de datos con RLS
- [ ] Autenticación y 2FA
- [ ] Módulos contables
- [ ] Suscripción Wompi
