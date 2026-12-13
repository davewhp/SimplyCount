// Página de inicio pública: qué es SimplyCount, módulos, cómo se hace un asiento, planes, quiénes somos y contacto.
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

const KPIS: [string, number, string][] = [
  ["Ventas del mes", 118_430_000, "#465bff"],
  ["Te deben", 246_400_000, "#16c7a2"],
  ["Debes a proveedores", 31_930_800, "#ff6f76"],
  ["En bancos y caja", 112_418_500, "#a38bff"],
];

// Ejemplo de asiento de una factura de venta con IVA del 19 % y su costo de ventas (cuentas del PUC)
const ASIENTO: [string, string, number, number][] = [
  ["1305", "Clientes", 11_900_000, 0],
  ["4135", "Comercio al por mayor y menor", 0, 10_000_000],
  ["2408", "IVA por pagar", 0, 1_900_000],
  ["6135", "Costo de ventas", 6_200_000, 0],
  ["1435", "Mercancías", 0, 6_200_000],
];

const SIDEBAR: IconName[] = ["home", "cart", "file", "box", "bank", "pie"];

const Check = () => (
  <span className="lp-check" aria-hidden="true">
    <Icon name="check-circle" size={20} />
  </span>
);

export default function Home() {
  const maxAging = Math.max(...AGING.map((a) => a[1]));
  const debitos = ASIENTO.reduce((s, a) => s + a[2], 0);
  const creditos = ASIENTO.reduce((s, a) => s + a[3], 0);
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
            <a href="#asientos">Cómo funciona</a>
            <a href="#contadores">Para contadores</a>
            <a href="#planes">Planes</a>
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
        <div className="lp-hero-band">
          <section className="lp-wrap lp-hero">
            <div className="lp-hero-copy lp-enter">
              <span className="lp-over">
                <i aria-hidden="true" />
                Contabilidad en la nube para empresas colombianas
              </span>
              <h1>
                Tu contabilidad clara, al día y <em>sin enredos</em>
              </h1>
              <p>
                Factura, cobra, paga a tus proveedores, controla tu inventario y tu nómina. SimplyCount hace los asientos por ti y te explica cada
                número en palabras sencillas.
              </p>
              <div className="lp-ctas">
                <a href="#contacto" className="lp-btn lp-btn-primary lp-btn-lg">
                  Pide tu demo
                  <Icon name="arrow-right" size={18} />
                </a>
                <Link href="/dashboard" prefetch={false} className="lp-btn lp-btn-lg">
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

            <figure className="lp-app" aria-label="Panel de SimplyCount con datos de ejemplo">
              <div className="lp-app-bar" aria-hidden="true">
                <span className="lp-app-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="lp-app-url">
                  <Icon name="lock" size={11} />
                  simplycount.vercel.app/dashboard
                </span>
              </div>
              <div className="lp-app-body">
                <div className="lp-app-side" aria-hidden="true">
                  <span>
                    <LogoMark size={26} />
                  </span>
                  {SIDEBAR.map((n, i) => (
                    <span key={n} className={i === 0 ? "on" : undefined}>
                      <Icon name={n} size={18} />
                    </span>
                  ))}
                </div>
                <div className="lp-app-main">
                  <div className="lp-app-head">
                    <div>
                      <b>Inicio</b>
                      <small>Así va tu empresa este mes</small>
                    </div>
                    <span className="lp-pill">
                      <i aria-hidden="true" />
                      Asientos al día
                    </span>
                  </div>
                  <div className="lp-mock-kpis">
                    {KPIS.map(([l, v, c]) => (
                      <div key={l} className="lp-mock-kpi">
                        <small>
                          <i style={{ background: c }} aria-hidden="true" />
                          {l}
                        </small>
                        <strong>{money(v)}</strong>
                      </div>
                    ))}
                  </div>
                  <figcaption className="lp-mock-title">
                    Te deben, por antigüedad <span>Datos de ejemplo</span>
                  </figcaption>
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
                </div>
              </div>
            </figure>
          </section>
        </div>

        <section id="funciones" className="lp-sec lp-white">
          <div className="lp-wrap">
            <span className="lp-kicker">Funciones</span>
            <h2>Todo lo que tu empresa necesita, en un solo lugar</h2>
            <p className="lp-lead">
              Cada módulo registra la contabilidad por ti. Tú trabajas con facturas, cobros y pagos; la app se encarga de los débitos y créditos.
            </p>
            <div className="lp-grid">
              {FEATURES.map(([icon, bg, fg, title, text]) => (
                <div key={title} className="lp-card lp-feature">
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

        <section id="asientos" className="lp-sec">
          <div className="lp-wrap lp-flow">
            <div>
              <span className="lp-kicker">Cómo funciona</span>
              <h2>Tú haces la factura. El asiento se escribe solo.</h2>
              <p className="lp-lead">Cada documento queda en partida doble con las cuentas del PUC, y los informes se actualizan al momento.</p>
              <ol className="lp-steps">
                <li>
                  <div>
                    <b>Registras la venta</b>
                    <span>Cliente, productos y precio. Nada más.</span>
                  </div>
                </li>
                <li>
                  <div>
                    <b>SimplyCount hace el asiento</b>
                    <span>Clientes, ingresos, IVA y, con el kardex, el costo de ventas.</span>
                  </div>
                </li>
                <li>
                  <div>
                    <b>Tus informes quedan al día</b>
                    <span>Balance, estado de resultados y libro mayor, sin digitar nada dos veces.</span>
                  </div>
                </li>
              </ol>
            </div>

            <figure className="lp-entry" aria-label="Ejemplo de asiento contable de una factura de venta">
              <div className="lp-entry-doc">
                <span className="lp-ic">
                  <Icon name="receipt" size={20} />
                </span>
                <div>
                  <b>Factura de venta FV-1042</b>
                  <small>Ejemplo · IVA 19 %</small>
                </div>
                <strong>{money(11_900_000)}</strong>
              </div>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Cuenta</th>
                    <th scope="col" className="num">
                      Débito
                    </th>
                    <th scope="col" className="num">
                      Crédito
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ASIENTO.map(([codigo, nombre, d, c]) => (
                    <tr key={codigo}>
                      <td>
                        <code>{codigo}</code>
                        {nombre}
                      </td>
                      <td className="num">{d ? money(d) : ""}</td>
                      <td className="num">{c ? money(c) : ""}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Sumas iguales</td>
                    <td className="num">{money(debitos)}</td>
                    <td className="num">{money(creditos)}</td>
                  </tr>
                </tfoot>
              </table>
              <div className="lp-entry-ok">
                <Icon name="check-circle" size={18} />
                El asiento cuadra: débitos y créditos iguales
              </div>
            </figure>
          </div>
        </section>

        <section id="contadores" className="lp-sec lp-white">
          <div className="lp-wrap">
            <span className="lp-kicker">Para quién</span>
            <h2>Hecho para el empresario y para su contador</h2>
            <p className="lp-lead">Las mismas cifras, explicadas a cada uno en su idioma.</p>
            <div className="lp-two">
              <div className="lp-card lp-who">
                <h3 className="lp-h2s">Si no eres contador</h3>
                <ul className="lp-list">
                  <li>
                    <Check />
                    Palabras sencillas en cada pantalla.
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
                <div className="lp-tags" aria-label="Así te habla la app">
                  <span className="lp-tag lp-tag-mint">Te deben</span>
                  <span className="lp-tag lp-tag-coral">Debes</span>
                  <span className="lp-tag lp-tag-indigo">Te queda</span>
                </div>
              </div>
              <div className="lp-card lp-who lp-who-dark">
                <h3 className="lp-h2s">Si eres contador</h3>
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
                <div className="lp-tags" aria-label="Cuentas del PUC">
                  <span className="lp-tag lp-tag-code">1105 Caja</span>
                  <span className="lp-tag lp-tag-code">1305 Clientes</span>
                  <span className="lp-tag lp-tag-code">2408 IVA</span>
                  <span className="lp-tag lp-tag-code">2365 Retención</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="planes" className="lp-sec">
          <div className="lp-wrap">
            <span className="lp-kicker">Planes</span>
            <h2>Un precio claro, sin cobros por usuario</h2>
            <p className="lp-lead">Un solo plan con todos los módulos. Pagas una vez al año.</p>
            <div className="lp-plans">
              <div className="lp-card lp-pad lp-plan-main">
                <span className="lp-over lp-over-plain">Plan anual</span>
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
                <a href="#contacto" className="lp-btn lp-btn-primary lp-btn-lg lp-plan-cta">
                  Pide tu demo
                  <Icon name="arrow-right" size={18} />
                </a>
              </div>
              <div className="lp-card lp-pad lp-plan-side">
                <span className="lp-over lp-over-mint">Empresa adicional</span>
                <div className="lp-price">
                  {money(PLAN.extraCompany)} <small>pago único</small>
                </div>
                <p className="lp-muted">Por cada empresa que agregues a tu cuenta, hasta {PLAN.maxCompanies} empresas.</p>
                <div className="lp-soon">
                  <div className="lp-soon-box">
                    <span className="lp-check" aria-hidden="true">
                      <Icon name="clock" size={20} />
                    </span>
                    Facturación electrónica DIAN: muy pronto
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="nosotros" className="lp-sec lp-dark">
          <div className="lp-wrap lp-two lp-center">
            <div>
              <span className="lp-kicker">Quiénes somos</span>
              <h2>Hecho en Colombia, para las pymes de aquí</h2>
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

        <section id="contacto" className="lp-sec lp-white">
          <div className="lp-wrap lp-two">
            <div>
              <span className="lp-kicker">Contacto</span>
              <h2>Hablemos</h2>
              <p className="lp-lead">Déjanos tus datos y te mostramos SimplyCount con datos de ejemplo de una empresa como la tuya.</p>
              <ul className="lp-contact-points">
                <li>
                  <span className="lp-ic" style={{ background: "#e8ebff", color: "#2f3fc0" }}>
                    <Icon name="play" size={18} />
                  </span>
                  Una demo guiada, con una empresa parecida a la tuya
                </li>
                <li>
                  <span className="lp-ic" style={{ background: "#e3f6f0", color: "#08624d" }}>
                    <Icon name="people" size={18} />
                  </span>
                  Para el empresario y para su contador
                </li>
              </ul>
            </div>
            <ContactForm />
          </div>
        </section>
      </main>

      <footer className="lp-foot-band">
        <div className="lp-wrap lp-foot">
          <span className="lp-foot-brand">
            <LogoMark size={26} />
            © V&amp;B Labs · SimplyCount, hecho en Colombia
          </span>
          <span className="lp-foot-links">
            <a href="#contacto">Contacto</a>
            <Link href="/dashboard" prefetch={false}>
              Entrar
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
