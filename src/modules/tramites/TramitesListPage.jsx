import { ProveedoresChat } from "./ChatTramitesPage";
import "./tramites.css";

export default function TramitesListPage() {
  return (
    <section className="page-container tramites-page">
      <header className="page-header">
        <h1>Trámites comunitarios</h1>
      </header>
      <ProveedoresChat />
    </section>
  );
}
