// Página de inicio pública: qué es SimplyCount, módulos, planes, quiénes somos y contacto.
import type { Metadata } from "next";
import Link from "next/link";
import LogoMark from "@/components/logo";
import { Icon, type IconName } from "@/components/icons";
import { money } from "@/lib/format";
import { MONTHLY_EQUIVALENT, PLAN } from "@/lib/planes";
import ContactForm from "./contacto-form";

export const metadata: Metadata = {
  title: "SimplyCount · Contabilidad clara para empresas colombianas",
  description:
    "Factura, cobra, paga a tus proveedores y controla inventario, nómina e impuestos. SimplyCount hace los asientos por ti con el PUC colombiano.",
};

const FEATURES: [IconName, string, string, string, string][] = [
  ["cart", "#e8ebff", "#2f3fc0", "Ventas y cartera", "Factura, cobra y mira quién te debe y desde cuándo."],
  ["file", "#fde8e9", "#a3262f", "Compras y por pagar", "Registra facturas de proveedores y no se te pase ningún pago."],
  ["box", "#e3f6f0", "#08624d", "Inventario con kardex", "Existencias y costo promedio al día; el costo de ventas sale solo."],
  ["bank", "#ece9f3", "#4b3f6b", "Tesorería y bancos", "Caja, bancos y conciliación con el extracto."],
  ["briefcase", "#fff1dd", "#8a4b00", "Nómina y PILA", "Liquida la nómina, las prestaciones y la seguridad social."],
  ["scale", "#e8ebff", "#2f3fc0", "Impuestos", "IVA y retenciones calculados con tus propios documentos."],
  ["pie", "#e3f6f0", "#08624d", "Informes", "Balance, estado de resultados y libro mayor; expórtalos a Excel."],
  ["calendar", "#ece9f3", "#4b3f6b", "Cierre de mes", "Revisa pendientes y bloquea el mes para que nada cambie."],
];

// Ilustración del panel (datos de ejemplo); mismos colores de antigüedad que la app (AGING_RAMP)
const AGING: [string, number, string][] = [
  ["Por vencer", 160_000_000, "#465bff"],
  ["1 a 30 días", 52_000_000, "#f3a0a5"],
  ["31 a 60 días", 18_000_000, "#ec7b82"],
  ["61 a 90 días", 6_000_000, "#e0565f"],
  ["Más de 90 días", 10_400_000, "#c23b43"],
];

const Check = () => (
  <span className="lp-check" aria-hidden="true">
    <Icon name="check-circle" size={20} />
  </span>
);

export default function Home() {
  const maxAging = Math.max(...AGING.map((a) => a[1]));
  return (
    <div className="lp">
      <header className="lp-navbar">
        <nav className="lp-wrap lp-nav" aria-label="Principal">
          <Link href="/" className="lp-brand">
            <LogoMark size={34} />
            SimplyCount
          </Link>
          <div className="lp-links">
            <a href="#funciones">Funciones</a>
            <a href="#contadores">Para contadores</a>
            <a href="#planes">Planes</a>
            <a href="#nosotros">Quiénes somos</a>
            <a href="#contacto">Contacto</a>
          </div>
          <Link href="/dashboard" prefetch={false} className="lp-btn">
            Entrar
          </Link>
          <a href="#contacto" className="lp-btn lp-btn-primary lp-nav-cta">
            Pide tu demo
          </a>
        </nav>
      </header>

      <main>
        <section className="lp-wrap lp-hero">
          <div>
            <span className="lp-over">Contabilidad en la nube para empresas colombianas</span>
            <h1>Tu contabilidad clara, al día y sin enredos</h1>
            <p>
              Factura, cobra, paga a tus proveedores, controla tu inventario y tu nómina. SimplyCount hace los asientos por ti y te explica cada número
              en palabras sencillas.
            </p>
            <div className="lp-ctas">
              <a href="#contacto" className="lp-btn lp-btn-primary">
                Pide tu demo
                <Icon name="arrow-right" size={18} />
              </a>
              <Link href="/dashboard" prefetch={false} className="lp-btn">
                Entrar a mi cuenta
              </Link>
            </div>
            <div className="lp-trust">
              <span>
                <Check />
                PUC colombiano y partida doble
              </span>
              <span>
                <Icon name="shield" size={20} />
                Verificación en dos pasos
              </span>
              <span>
                <Icon name="building" size={20} />
                Hasta {PLAN.maxCompanies} empresas por cuenta
              </span>
            </div>
          </div>
          <figure className="lp-mock" aria-label="Ejemplo del panel de SimplyCount con datos de muestra">
            <div className="lp-mock-kpis">
              {[
                ["Ventas del mes", 118_430_000],
                ["Te deben", 246_400_000],
                ["Debes a proveedores", 31_930_800],
                ["En bancos y caja", 112_418_500],
              ].map(([l, v]) => (
                <div key={l} className="lp-mock-kpi">
                  <small>{l}</small>
                  <strong>{money(Number(v))}</strong>
                </div>
              ))}
            </div>
            <figcaption className="lp-mock-title">Te deben, por antigüedad</figcaption>
            <ul className="lp-bars">
              {AGING.map(([l, v, c]) => (
                <li key={l} title={`${l}: ${money(v)}`}>
                  <span>{l}</span>
                  <span className="lp-bar">
                    <i style={{ width: `${Math.max(3, (v / maxAging) * 100)}%`, background: c }} />
                  </span>
                  <strong>{money(v)}</strong>
                </li>
              ))}
            </ul>
            <small className="lp-fine">Datos de ejemplo</small>
          </figure>
        </section>

        <section id="funciones" className="lp-sec lp-white">
          <div className="lp-wrap">
            <h2>Todo lo que tu empresa necesita, en un solo lugar</h2>
            <p className="lp-lead">
              Cada módulo registra la contabilidad por ti. Tú trabajas con facturas, cobros y pagos; la app se encarga de los débitos y créditos.
            </p>
            <div className="lp-grid">
              {FEATURES.map(([icon, bg, fg, title, text]) => (
                <div key={title} className="lp-card">
                  <span className="lp-ic" style={{ background: bg, color: fg }}>
                    <Icon name={icon} size={22} />
                  </span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="contadores" className="lp-sec">
          <div className="lp-wrap lp-two">
            <div className="lp-card lp-pad">
              <h2 className="lp-h2s">Si no eres contador</h2>
              <ul className="lp-list">
                <li>
                  <Check />
                  Palabras sencillas: «te deben», «debes», «te queda».
                </li>
                <li>
                  <Check />
                  La app te avisa qué está vencido y qué falta por hacer.
                </li>
                <li>
                  <Check />
                  Cada pantalla te explica qué significa cada número.
                </li>
              </ul>
            </div>
            <div className="lp-card lp-pad">
              <h2 className="lp-h2s">Si eres contador</h2>
              <ul className="lp-list">
                <li>
                  <Check />
                  PUC, partida doble, balance de prueba y libro mayor.
                </li>
                <li>
                  <Check />
                  Retenciones, IVA, deterioro de cartera, kardex y cierre de periodos.
                </li>
                <li>
                  <Check />
                  Hasta {PLAN.maxCompanies} empresas por cuenta, con usuarios y roles. Exporta a Excel.
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section id="planes" className="lp-sec lp-white">
          <div className="lp-wrap">
            <h2>Planes</h2>
            <p className="lp-lead">Un precio claro, sin cobros por usuario.</p>
            <div className="lp-plans">
              <div className="lp-card lp-pad lp-plan-main">
                <span className="lp-over">Plan anual</span>
                <div className="lp-price">
                  {money(PLAN.annual)} <small>al año</small>
                </div>
                <p className="lp-muted">Equivale a {money(MONTHLY_EQUIVALENT)} al mes.</p>
                <ul className="lp-list">
                  <li>
                    <Check />1 empresa incluida
                  </li>
                  <li>
                    <Check />
                    Usuarios ilimitados con roles (dueño, contador, solo lectura)
                  </li>
                  <li>
                    <Check />
                    Todos los módulos: ventas, compras, inventario, nómina, tesorería, impuestos e informes
                  </li>
                  <li>
                    <Check />
                    Verificación en dos pasos
                  </li>
                </ul>
                <a href="#contacto" className="lp-btn lp-btn-primary lp-plan-cta">
                  Pide tu demo
                </a>
              </div>
              <div className="lp-card lp-pad">
                <span className="lp-over lp-over-mint">Empresa adicional</span>
                <div className="lp-price">
                  {money(PLAN.extraCompany)} <small>pago único</small>
                </div>
                <p className="lp-muted">Por cada empresa que agregues a tu cuenta, hasta {PLAN.maxCompanies} empresas.</p>
                <ul className="lp-list">
                  <li>
                    <span className="lp-check" aria-hidden="true">
                      <Icon name="clock" size={20} />
                    </span>
                    Facturación electrónica DIAN: muy pronto
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section id="nosotros" className="lp-sec lp-dark">
          <div className="lp-wrap lp-two lp-center">
            <div>
              <h2>Quiénes somos</h2>
              <p className="lp-about">
                SimplyCount es un producto de <strong>V&amp;B Labs</strong>, una empresa colombiana de tecnología que crea herramientas para que las
                pymes trabajen con orden y con menos esfuerzo. Lo construimos pensando en el empresario que no es contador y en el contador que lleva
                varias empresas.
              </p>
            </div>
            <div className="lp-card">
              <ul className="lp-list">
                <li>
                  <Check />
                  Hecho en Colombia, con el PUC y la normativa local
                </li>
                <li>
                  <Check />
                  Tus datos protegidos y separados por empresa
                </li>
                <li>
                  <Check />
                  Mejoras constantes según lo que piden nuestros clientes
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section id="contacto" className="lp-sec">
          <div className="lp-wrap lp-two">
            <div>
              <h2>Hablemos</h2>
              <p className="lp-lead">Déjanos tus datos y te mostramos SimplyCount con datos de ejemplo de una empresa como la tuya.</p>
            </div>
            <ContactForm />
          </div>
        </section>
      </main>

      <footer className="lp-wrap lp-foot">
        <span>© V&amp;B Labs · SimplyCount, hecho en Colombia</span>
        <span className="lp-foot-links">
          <a href="#contacto">Contacto</a>
          <Link href="/dashboard" prefetch={false}>Entrar</Link>
        </span>
      </footer>
    </div>
  );
}
