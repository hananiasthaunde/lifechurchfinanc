import type { Child } from "hono/jsx";
import { html } from "hono/html";
import { allowed, modules, type Actor } from "../db";

export const Icon = ({ name }: { name: string }) => (
  <i aria-hidden="true" class={"ri-" + name + "-line"} />
);
export const Brand = () => (
  <a href="/" class="brand">
    Life Church
  </a>
);
function Document({ title, children }: { title: string; children: Child }) {
  return (
    <html lang="pt-MZ">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>{title} · Life Church</title>
        <link rel="icon" href="/assets/church.png" />
        <link rel="stylesheet" href="/build/remixicon.css" />
        <link rel="stylesheet" href="/assets/style.css" />
        <script type="module" src="/build/client.js"></script>
      </head>
      <body>{children}</body>
    </html>
  );
}
export const doc = (title: string, children: Child) =>
  html`<!doctype html>${(<Document title={title}>{children}</Document>)}`;
export function page(user: Actor, area: string, title: string, content: Child) {
  const links = [
    ["dashboard", "Página inicial", "home-5"],
    ...Object.entries(modules).map(([key, [label, icon]]) => [
      key,
      label,
      icon,
    ]),
    ["presencas", "Presenças", "check-double"],
    ["relatorios", "Relatórios", "file-chart"],
    ["actividade", "Actividade", "history"],
  ];
  return doc(
    title,
    <div class="shell">
      <aside id="sidebar">
        <Brand />
        <small>Menu principal</small>
        <nav>
          {links
            .filter(([key]) => key === "dashboard" || allowed(user, key))
            .map(([key, label, icon]) => (
              <a
                href={"/" + key}
                aria-current={key === area ? "page" : undefined}
              >
                <Icon name={icon} />
                {label}
              </a>
            ))}
        </nav>
        <form method="post" action="/logout">
          <button class="plain">
            <Icon name="logout-box" /> Sair
          </button>
        </form>
      </aside>
      <button class="overlay" data-menu aria-label="Fechar menu"></button>
      <div class="workspace">
        <header>
          <button class="plain mobile" data-menu aria-label="Abrir menu">
            <Icon name="menu" />
          </button>
          <strong>{title}</strong>
          <div class="account">
            <div>
              <b>{user.name}</b>
              <span>{user.role}</span>
            </div>
            <span class="avatar">{user.name[0].toUpperCase()}</span>
          </div>
        </header>
        <main>{content}</main>
      </div>
    </div>,
  );
}
export function loginPage(error: boolean) {
  return doc(
    "Entrar",
    <main class="welcome">
      <div class="login panel">
        <Brand />
        <h1>Bem-vindo(a)</h1>
        <p>Faça login para continuar</p>
        <form action="/login" method="post" id="login">
          {error && (
            <p role="alert">
              Email ou senha incorrectos, ou conta sem aprovação.
            </p>
          )}
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              maxlength={254}
              autocomplete="username"
              placeholder="nome@exemplo.org"
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              id="password"
              required
              maxlength={256}
              autocomplete="current-password"
              placeholder="Introduza a senha"
            />
          </label>
          <input type="hidden" name="proof" />
          <button disabled>
            Entrar <Icon name="arrow-right" />
          </button>
          <p id="login-status" role="status">
            Active o JavaScript e utilize uma ligação segura.
          </p>
        </form>
      </div>
    </main>,
  );
}
export function home() {
  return doc(
    "Gestão financeira",
    <div class="home">
      <header>
        <Brand />
        <a class="btn" href="/login">
          Entrar <Icon name="login-box" />
        </a>
      </header>
      <main>
        <section class="hero">
          <div>
            <small>Life Church &nbsp; / &nbsp; Finanças</small>
            <h1>Sistema de Gestão Financeira da Igreja</h1>
            <p>
              Organize as entradas, as saídas e os relatórios financeiros da sua
              igreja com eficiência e transparência.
            </p>
            <a class="btn" href="/login">
              Aceder ao portal <Icon name="arrow-right" />
            </a>
          </div>
          <img alt="Life Church" src="/assets/church.png" />
        </section>
        <section class="features">
          {[
            [
              "arrow-right-circle",
              "Registo de entradas",
              "Registe as ofertas e os dízimos de cada culto.",
            ],
            [
              "arrow-left-circle",
              "Controlo de saídas",
              "Acompanhe as despesas por categoria.",
            ],
            [
              "file-chart",
              "Relatórios detalhados",
              "Consulte os movimentos e exporte os dados em CSV.",
            ],
          ].map(([icon, title, desc]) => (
            <article>
              <Icon name={icon} />
              <h2>{title}</h2>
              <p>{desc}</p>
            </article>
          ))}
        </section>
      </main>
    </div>,
  );
}
export function errorPage(message: string) {
  return doc(
    "Aviso",
    <main class="welcome">
      <div class="panel login">
        <Brand />
        <h1>Não foi possível continuar</h1>
        <p role="alert">{message}</p>
        <button data-back>Voltar</button>
      </div>
    </main>,
  );
}
