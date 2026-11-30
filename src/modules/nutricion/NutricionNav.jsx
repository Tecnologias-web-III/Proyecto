import { NavLink, useLocation } from "react-router-dom";
import { Bell, Calendar, Droplets, FileText, Images } from "lucide-react";

export function useNutricionBasePath() {
  const { pathname } = useLocation();
  return pathname.startsWith("/salud") ? "/salud" : "/nutricion";
}

export default function NutricionNav() {
  const basePath = useNutricionBasePath();

  const enlaces = [
    { to: basePath, label: "Citas e IMC", icon: Calendar, end: true },
    { to: `${basePath}/progreso`, label: "Galería y Evolución", icon: Images },
    { to: `${basePath}/hidratacion`, label: "Hidratación y Metas", icon: Droplets },
    { to: `${basePath}/notificaciones`, label: "Notificaciones", icon: Bell },
    { to: `${basePath}/reporte-pdf`, label: "Reporte PDF", icon: FileText },
  ];

  return (
    <nav className="nutricion-subnav" aria-label="Navegación de Salud y Nutrición">
      {enlaces.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `nutricion-subnav-link${isActive ? " active" : ""}`
          }
        >
          <Icon size={16} aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
