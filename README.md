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

## Estado
- [ ] Repositorio remoto privado en GitHub (pendiente: reconectar GitHub)
- [ ] Proyecto Supabase creado
- [ ] Esquema de base de datos con RLS
- [ ] Autenticación y 2FA
- [ ] Módulos contables
- [ ] Suscripción Wompi
