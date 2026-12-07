import { Link } from "react-router-dom";
import "./tramites.css";

export default function TramitesListPage() {
  return (
    <section className="page-container tramites-page">
      <header className="page-header">
        <h1>Trámites comunitarios</h1>
        <p>Estado del módulo ciudadano de gestión de trámites.</p>
      </header>

      <section className="placeholder-card tramites-bloque tramites-restructuracion" aria-labelledby="tramites-estado">
        <span className="badge-institucional">En restructuración</span>
        <h2 id="tramites-estado">En restructuración</h2>
        <p className="tramites-resultados">
          Esta sección se encuentra actualmente en restructuración para mejorar el registro y seguimiento de solicitudes.
        </p>
        <div className="tramites-acciones">
          <Link className="btn-primary" to="/">Volver al inicio</Link>
        </div>
      </section>
    </section>
  );
}
