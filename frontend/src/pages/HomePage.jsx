import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/context/AuthContext.jsx";
import { SnowEffect } from "../components/SnowEffect.jsx";
import { ChristmasScenery } from "../components/ChristmasScenery.jsx";
import { ChristmasLights } from "../components/ChristmasLights.jsx";
import { IconChevronRight } from "../components/icons.jsx";
import { menuDe } from "../config/menu.js";
import { esTemporadaNavidena } from "../utils/temporada.js";

const formatToday = () => {
  const text = new Intl.DateTimeFormat("es-HN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const saludo = () => {
  const hora = new Date().getHours();
  if (hora < 12) return "Buenos días";
  return hora < 19 ? "Buenas tardes" : "Buenas noches";
};

export const HomePage = () => {
  const { user } = useAuth();
  const firstName = user?.name?.split(" ")[0];
  const navidad = esTemporadaNavidena();

  // Todos los módulos disponibles, menos la propia página de Inicio
  const accesos = menuDe(user).flatMap((grupo) =>
    grupo.opciones.filter((o) => o.to !== "/").map((o) => ({ ...o, grupo: grupo.titulo }))
  );

  return (
    <>
      {navidad && (
        <>
          <SnowEffect />
          <ChristmasScenery />
        </>
      )}

      <section className="home-hero">
        {navidad && <ChristmasLights />}
        <div className="home-hero-main">
          <p className="home-hero-eyebrow">Panel principal</p>
          <h1 className="home-hero-title">{saludo()}, {firstName}</h1>
          <p className="home-hero-text">
            Elige un módulo para comenzar. Aquí tienes todo lo disponible para tu cuenta.
          </p>
          {navidad && (
            <span className="home-chip">
              <span className="xmas-greeting">🎄 ¡Feliz Navidad! ✨</span>
            </span>
          )}
        </div>
        <div className="home-hero-side">
          <span className="home-hero-date">{formatToday()}</span>
          <span className="home-hero-role">
            {user?.role === "admin" ? "Administrador" : "Usuario"}
          </span>
        </div>
      </section>

      {accesos.length > 0 && (
        <section className="home-modules" aria-labelledby="home-modules-title">
          <div className="home-modules-head">
            <h2 id="home-modules-title" className="home-modules-title">Accesos rápidos</h2>
            <span className="page-chip">
              {accesos.length} {accesos.length === 1 ? "módulo" : "módulos"}
            </span>
          </div>
          <div className="home-grid">
            {accesos.map(({ to, texto, descripcion, grupo, icono: Icono }) => (
              <Link key={to} to={to} className="home-card">
                <span className="home-card-icon"><Icono /></span>
                <span className="home-card-body">
                  <span className="home-card-group">{grupo}</span>
                  <span className="home-card-title">{texto}</span>
                  <span className="home-card-text">{descripcion}</span>
                </span>
                <span className="home-card-go" aria-hidden="true"><IconChevronRight /></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
};
