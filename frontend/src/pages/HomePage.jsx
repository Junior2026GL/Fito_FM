import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/context/AuthContext.jsx";
import { SnowEffect } from "../components/SnowEffect.jsx";
import { ChristmasScenery } from "../components/ChristmasScenery.jsx";
import { ChristmasLights } from "../components/ChristmasLights.jsx";
import { IconChevronRight } from "../components/icons.jsx";
import { menuDe } from "../config/menu.js";
import { esTemporadaNavidena } from "../utils/temporada.js";

// Partes de la fecha de hoy para la ficha de calendario
const partesDeHoy = () => {
  const hoy = new Date();
  const texto = (opciones) => new Intl.DateTimeFormat("es-HN", opciones).format(hoy);
  return {
    dia: hoy.getDate(),
    semana: texto({ weekday: "long" }),
    mes: texto({ month: "long" }),
    anio: hoy.getFullYear()
  };
};

// Días que faltan para el 25 de diciembre; null si ya pasó
const diasParaNavidad = () => {
  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const dias = Math.round((new Date(ahora.getFullYear(), 11, 25) - hoy) / 86_400_000);
  return dias >= 0 && dias <= 60 ? dias : null;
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
  const fecha = partesDeHoy();
  const faltan = navidad ? diasParaNavidad() : null;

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
          <div className="home-hero-tags">
            <span className="home-hero-eyebrow">Panel principal</span>
            <span className="home-hero-role">
              {user?.role === "admin" ? "Administrador" : "Usuario"}
            </span>
          </div>
          <h1 className="home-hero-title">
            {saludo()}, <em>{firstName}</em>
          </h1>
          <p className="home-hero-text">
            Elige un módulo para comenzar. Aquí tienes todo lo disponible para tu cuenta.
          </p>
          {navidad && <div className="xmas-greeting">🎄 ¡Feliz Navidad! ✨</div>}
        </div>

        <div className="home-hero-side">
          <div className="home-tile">
            <span className="home-tile-top">{fecha.semana}</span>
            <strong className="home-tile-number">{fecha.dia}</strong>
            <span className="home-tile-bottom">{fecha.mes} {fecha.anio}</span>
          </div>
          {faltan !== null && (
            <div className="home-tile is-xmas">
              <span className="home-tile-top">{faltan === 0 ? "Hoy es" : faltan === 1 ? "Falta" : "Faltan"}</span>
              <strong className="home-tile-number">{faltan === 0 ? "🎄" : faltan}</strong>
              <span className="home-tile-bottom">
                {faltan === 0 ? "Navidad" : faltan === 1 ? "día para Navidad" : "días para Navidad"}
              </span>
            </div>
          )}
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
