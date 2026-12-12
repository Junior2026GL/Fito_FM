import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/context/AuthContext.jsx";
import { hasModuleAccess } from "../config/modules.js";
import { IconLogout, IconKey, IconChevronDown, IconMenu, IconShield } from "../components/icons.jsx";
import {
  MenuInicio, MenuDashboard, MenuDiputados, MenuDistrito, MenuUrna, MenuAuditoria, MenuUsuarios
} from "../components/menuIcons.jsx";
import { ChangePasswordModal } from "../components/ChangePasswordModal.jsx";
import { TwoFactorModal } from "../features/auth/components/TwoFactorModal.jsx";
import { ErrorBoundary } from "../components/ErrorBoundary.jsx";
import gorraLogo from "../assets/gorra.PNG";

const PAGE_TITLES = {
  "/": "Inicio",
  "/dashboard": "Dashboard",
  "/diputados": "Diputados Elecciones Generales 2025",
  "/distrito-central": "Distrito Central",
  "/jrv": "Editar JRV",
  "/auditoria": "Auditoría",
  "/usuarios": "Usuarios"
};

// Menú lateral agrupado; cada opción se muestra solo si el usuario tiene acceso
const MENU = [
  {
    titulo: "General",
    opciones: [
      { to: "/", texto: "Inicio", icono: MenuInicio, end: true },
      { to: "/dashboard", texto: "Dashboard", icono: MenuDashboard, modulo: "dashboard" }
    ]
  },
  {
    titulo: "Elecciones",
    opciones: [
      { to: "/diputados", texto: "Diputados Elecciones Generales 2025", icono: MenuDiputados, modulo: "diputados" },
      { to: "/distrito-central", texto: "Distrito Central", icono: MenuDistrito, modulo: "distrito_central" },
      { to: "/jrv", texto: "Editar JRV", icono: MenuUrna, modulo: "jrv" }
    ]
  },
  {
    titulo: "Administración",
    opciones: [
      { to: "/auditoria", texto: "Auditoría", icono: MenuAuditoria, modulo: "auditoria" },
      { to: "/usuarios", texto: "Usuarios", icono: MenuUsuarios, soloAdmin: true }
    ]
  }
];

export const MainLayout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pageTitle = PAGE_TITLES[pathname] ?? "Panel de administración";
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [twoFactorModalOpen, setTwoFactorModalOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuRef = useRef(null);

  // Menú lateral en pantallas pequeñas: se cierra con Escape y bloquea el scroll del fondo mientras está abierto
  useEffect(() => {
    if (!sidebarOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };
    const previousOverflow = document.body.style.overflow;

    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [sidebarOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const handlePointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const initials = user?.name
    ? user.name
        .split(" ")
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
    : "?";

  const grupos = MENU.map((grupo) => ({
    ...grupo,
    opciones: grupo.opciones.filter((o) => {
      if (o.soloAdmin) return user?.role === "admin";
      return !o.modulo || hasModuleAccess(user, o.modulo);
    })
  })).filter((grupo) => grupo.opciones.length > 0);

  return (
    <div className="app-shell">
      {/* ── SIDEBAR ── */}
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}
      <aside id="sidebar" className={`sidebar${sidebarOpen ? " open" : ""}`}>
        {/* Brand */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-ring">
            <div className="sidebar-brand-circle">
              <img src={gorraLogo} alt="FITO" className="sidebar-brand-logo" />
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav
          className="sidebar-nav"
          onClick={(event) => {
            // Al elegir una sección, el menú se cierra (solo se nota en pantallas pequeñas)
            if (event.target.closest("a")) setSidebarOpen(false);
          }}
        >
          {grupos.map((grupo) => (
            <div className="sidebar-group" key={grupo.titulo}>
              <div className="sidebar-section">{grupo.titulo}</div>
              {grupo.opciones.map(({ to, texto, icono: Icono, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  title={texto}
                  className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                >
                  <span className="sidebar-icon"><Icono /></span>
                  <span className="sidebar-label">{texto}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="app-main">
        {/* ── HEADER ── */}
        <header className="topbar">
          <button
            type="button"
            className="topbar-menu-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir menú"
            aria-controls="sidebar"
            aria-expanded={sidebarOpen}
          >
            <IconMenu />
          </button>

          <div className="topbar-title">
            <span className="topbar-eyebrow">Panel de administración</span>
            <span className="topbar-page">{pageTitle}</span>
          </div>
          <div className="topbar-menu" ref={menuRef}>
            <button
              type="button"
              className="topbar-user"
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span className="topbar-avatar">{initials}</span>
              <span className="topbar-user-info">
                <span className="topbar-user-name">{user?.name}</span>
                <span className="topbar-user-role">
                  {user?.role === "admin" ? "Administrador" : "Usuario"}
                </span>
              </span>
              <span className={`topbar-chevron${menuOpen ? " open" : ""}`}>
                <IconChevronDown />
              </span>
            </button>

            {menuOpen && (
              <div className="topbar-dropdown" role="menu">
                <button
                  type="button"
                  className="topbar-dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setPasswordModalOpen(true);
                  }}
                >
                  <IconKey />
                  Cambiar contraseña
                </button>
                <button
                  type="button"
                  className="topbar-dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setTwoFactorModalOpen(true);
                  }}
                >
                  <IconShield />
                  Verificación en dos pasos
                </button>
                <button
                  type="button"
                  className="topbar-dropdown-item danger"
                  role="menuitem"
                  onClick={handleLogout}
                >
                  <IconLogout />
                  Salir
                </button>
              </div>
            )}
          </div>
        </header>

        {/* ── CONTENT ── */}
        <main className="page-content">
          <div className="page-container">
            <ErrorBoundary variant="section" resetKey={pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>

        {/* ── FOOTER ── */}
        <footer className="app-footer">
          <div className="app-footer-brand">
            <img src={gorraLogo} alt="" className="app-footer-logo" />
            <span>
              © {new Date().getFullYear()} <strong>FITO</strong> · Todos los derechos reservados
            </span>
          </div>
        </footer>
      </div>

      {passwordModalOpen && (
        <ChangePasswordModal onClose={() => setPasswordModalOpen(false)} />
      )}
      {twoFactorModalOpen && (
        <TwoFactorModal onClose={() => setTwoFactorModalOpen(false)} />
      )}
    </div>
  );
};
