// Iconos del menú lateral: trazo con relleno suave (dos tonos). Toman el color del texto.

const Svg = ({ children }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

// Zona rellena del icono
const tono = { fill: "currentColor", fillOpacity: 0.22 };

export const MenuInicio = () => (
  <Svg>
    <path {...tono} d="M5 9.6V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.6l-7-5.6z" />
    <path d="M3 11l9-7.5 9 7.5" />
    <path d="M10 21v-5a2 2 0 0 1 4 0v5" />
  </Svg>
);

// Gráfica de barras
export const MenuDashboard = () => (
  <Svg>
    <rect {...tono} x="3" y="3" width="18" height="18" rx="4" />
    <path d="M8 16v-4M12 16V8M16 16v-6" />
  </Svg>
);

// Congreso
export const MenuDiputados = () => (
  <Svg>
    <path {...tono} d="M12 3l9 5H3z" />
    <path d="M5.5 11v6M10 11v6M14 11v6M18.5 11v6" />
    <path d="M3 20.5h18" />
  </Svg>
);

// Ubicación sobre el mapa
export const MenuDistrito = () => (
  <Svg>
    <path {...tono} d="M12 16s-6-5.1-6-9.5a6 6 0 0 1 12 0C18 10.900 12 16 12 16z" />
    <circle cx="12" cy="6.5" r="2" />
    <path d="M6.500 16.5L3 18.200V21.500l6-2 6 2 6-2.500v-3.300l-3.500 1" />
  </Svg>
);

// Urna electoral con la papeleta
export const MenuUrna = () => (
  <Svg>
    <path {...tono} d="M4 11h16v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    <path d="M7.500 11V4.500A1.500 1.500 0 0 1 9 3h6a1.500 1.500 0 0 1 1.500 1.500V11" />
    <path d="M9.800 7l1.600 1.600L14.500 5.500" />
    <path d="M2.500 11h19" />
  </Svg>
);

export const MenuAuditoria = () => (
  <Svg>
    <path {...tono} d="M12 3l8 3v5.500c0 4.700-3.300 8-8 9.500-4.700-1.500-8-4.800-8-9.500V6z" />
    <path d="M8.500 12l2.500 2.500 4.500-5" />
  </Svg>
);

export const MenuUsuarios = () => (
  <Svg>
    <circle {...tono} cx="9" cy="8" r="3.500" />
    <path {...tono} d="M2.500 20a6.500 6.500 0 0 1 13 0z" />
    <path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.600A6.500 6.500 0 0 1 21.500 20" />
  </Svg>
);
