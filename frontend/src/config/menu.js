import { hasModuleAccess } from "./modules.js";
import {
  MenuInicio, MenuDashboard, MenuDiputados, MenuDistrito, MenuUrna, MenuAuditoria, MenuUsuarios
} from "../components/menuIcons.jsx";

// Opciones del sistema agrupadas. Las usan el menú lateral y los accesos de la página de Inicio.
const MENU = [
  {
    titulo: "General",
    opciones: [
      { to: "/", texto: "Inicio", icono: MenuInicio, end: true },
      { to: "/dashboard", texto: "Dashboard", icono: MenuDashboard, modulo: "dashboard",
        descripcion: "Resumen general del sistema y carga electoral por municipio." }
    ]
  },
  {
    titulo: "Elecciones",
    opciones: [
      { to: "/diputados", texto: "Diputados Elecciones Generales 2025", icono: MenuDiputados, modulo: "diputados",
        descripcion: "Consulta el detalle de cada municipio en el mapa o en la lista." },
      { to: "/distrito-central", texto: "Distrito Central", icono: MenuDistrito, modulo: "distrito_central",
        descripcion: "Resultados de diputados por ciudad, sector y centro de votación." },
      { to: "/jrv", texto: "Editar JRV", icono: MenuUrna, modulo: "jrv",
        descripcion: "Busca una JRV por su número de urna y corrige sus votos." }
    ]
  },
  {
    titulo: "Administración",
    opciones: [
      { to: "/auditoria", texto: "Auditoría", icono: MenuAuditoria, modulo: "auditoria",
        descripcion: "Bitácora de acciones realizadas en el sistema." },
      { to: "/usuarios", texto: "Usuarios", icono: MenuUsuarios, soloAdmin: true,
        descripcion: "Gestión de cuentas y permisos de acceso." }
    ]
  }
];

// Solo las opciones a las que el usuario tiene acceso
export const menuDe = (user) =>
  MENU.map((grupo) => ({
    ...grupo,
    opciones: grupo.opciones.filter((o) => {
      if (o.soloAdmin) return user?.role === "admin";
      return !o.modulo || hasModuleAccess(user, o.modulo);
    })
  })).filter((grupo) => grupo.opciones.length > 0);
