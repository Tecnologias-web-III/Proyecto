import { NavLink, useLocation } from "react-router-dom";

export function useNutricionBasePath() {
  const { pathname } = useLocation();
  return pathname.startsWith("/salud") ? "/salud" : "/nutricion";
}

export default function NutricionNav() {
  const basePath = useNutricionBasePath();

  const enlaces = [
    { to: basePath, label: "Citas e IMC", end: true },
    { to: `${basePath}/progreso`, label: "Galería y evolución" },
    { to: `${basePath}/hidratacion`, label: "Hidratación y metas" },
    { to: `${basePath}/notificaciones`, label: "Notificaciones" },
    { to: `${basePath}/reporte-pdf`, label: "Reporte PDF" },
  ];

  return (
    <nav className="nutricion-subnav" aria-label="Navegación de Salud y Nutrición">
      {enlaces.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `nutricion-subnav-link${isActive ? " active" : ""}`
          }
        >
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
