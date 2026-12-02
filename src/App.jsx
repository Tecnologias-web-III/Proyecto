import {
  BrowserRouter,
  Link,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./modules/auth/AuthContext";
import { ProtectedRoute } from "./modules/auth/ProtectedRoute";
import { LoginPage } from "./modules/auth/LoginPage";
import { RegisterPage } from "./modules/auth/RegisterPage";
import { ProfilePage } from "./modules/auth/ProfilePage";
import { DashboardPage } from "./modules/dashboard/DashboardPage";
import { AboutPage } from "./modules/dashboard/AboutPage";
import { AdminPanelPage } from "./modules/dashboard/AdminPanelPage";
import TramitesListPage from "./modules/tramites/TramitesListPage";
import TramiteFormPage from "./modules/tramites/TramiteFormPage";
import TramiteDetailPage from "./modules/tramites/TramiteDetailPage";
import HistorialTomasPage from "./modules/tramites/HistorialTomasPage";
import NutricionRoutes from "./modules/nutricion/NutricionRoutes";
import { Navbar } from "./shared/components/Navbar";
import { Footer } from "./shared/components/Footer";
import ReportesListPage from "./modules/infraestructura/ReportesListPage";
import ReporteFormPage from "./modules/infraestructura/ReporteFormPage";
import ReporteDetailPage from "./modules/infraestructura/ReporteDetailPage";
import EspecialistasCatalogo from "./modules/infraestructura/EspecialistasCatalogo";

function ModuloEnDesarrollo({ titulo, responsable, descripcion, children }) {
  if (titulo.includes("Infraestructura")) {
    return (
      <Routes>
        <Route index element={<ReportesListPage />} />
        <Route path="reportes" element={<ReportesListPage />} />
        <Route path="reportes/nuevo" element={<ReporteFormPage />} />
        <Route path="reportes/editar/:reporteId" element={<ReporteFormPage />} />
        <Route path="reportes/:reporteId" element={<ReporteDetailPage />} />
        <Route path="especialistas" element={<EspecialistasCatalogo />} />
        <Route path="*" element={<Navigate to="reportes" replace />} />
      </Routes>
    );
  }
  return (
    <div className="page-container">
      <div className="placeholder-card">
        <span className="badge-institucional">{responsable}</span>
        <h2>{titulo}</h2>
        <p>{descripcion}</p>
        {children}
      </div>
    </div>
  );
}

function GuestRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="loading-screen">
        <p>Verificando sesion activa...</p>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function NotFoundPage() {
  return (
    <div className="page-container not-found-page">
      <section className="not-found-card">
        <span className="not-found-code">404</span>
        <h1>Esta página no existe</h1>
        <p>La dirección solicitada no está disponible.</p>
        <Link to="/" className="btn-primary">Volver a Inicio</Link>
      </section>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppLayout />
      </BrowserRouter>
    </AuthProvider>
  );
}

function AppLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const mostrarFooter =
    Boolean(user) && !["/login", "/register"].includes(location.pathname);

  return (
    <div className="app-shell">
      <Navbar />
      <main className="main-content">
        <Routes>
          <Route
            path="/login"
            element={
              <GuestRoute>
                <LoginPage />
              </GuestRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestRoute>
                <RegisterPage />
              </GuestRoute>
            }
          />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          <Route
            path="/perfil"
            element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute soloAdmin={true}>
                <AdminPanelPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/about"
            element={
              <ProtectedRoute>
                <AboutPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/acerca-de"
            element={
              <ProtectedRoute>
                <Navigate to="/about" replace />
              </ProtectedRoute>
            }
          />

          <Route
            path="/infraestructura/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <ModuloEnDesarrollo
                  titulo="Módulo de Infraestructura Cantonal (TicoReporte)"
                  responsable="Asignado a Perfil 2"
                  descripcion="Reportes ciudadanos con evidencia fotográfica, mapa comunitario y catálogo de especialistas."
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reportes/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <ModuloEnDesarrollo
                  titulo="Módulo de Infraestructura Cantonal (TicoReporte)"
                  responsable="Asignado a Perfil 2"
                  descripcion="Reportes ciudadanos con evidencia fotográfica, mapa comunitario y catálogo de especialistas."
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/nutricion/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <NutricionRoutes />
              </ProtectedRoute>
            }
          />
          <Route
            path="/salud/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <NutricionRoutes />
              </ProtectedRoute>
            }
          />
          <Route
            path="/medicamentos/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <ModuloEnDesarrollo
                  titulo="Módulo de Inventario de Medicamentos y Farmacias (MedicApp)"
                  responsable="Asignado a Perfil 4"
                  descripcion="Botiquín personal con alertas de stock bajo, tarjeta digital de emergencia médica y mapa interactivo de farmacias."
                >
                  <Link to="/medicamentos/historial">Historial de tomas</Link>
                </ModuloEnDesarrollo>
              </ProtectedRoute>
            }
          />
          <Route
            path="/botiquin/*"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <ModuloEnDesarrollo
                  titulo="Módulo de Inventario de Medicamentos y Farmacias (MedicApp)"
                  responsable="Asignado a Perfil 4"
                  descripcion="Botiquín personal con alertas de stock bajo, tarjeta digital de emergencia médica y mapa interactivo de farmacias."
                >
                  <Link to="/botiquin/historial">Historial de tomas</Link>
                </ModuloEnDesarrollo>
              </ProtectedRoute>
            }
          />
          <Route
            path="/tramites"
            element={
              <ProtectedRoute soloCiudadano={true}>
                <TramitesListPage />
              </ProtectedRoute>
            }
          />
          <Route path="/tramites/nuevo" element={<ProtectedRoute soloCiudadano={true}><TramiteFormPage /></ProtectedRoute>} />
          <Route path="/tramites/:tramiteId" element={<ProtectedRoute soloCiudadano={true}><TramiteDetailPage /></ProtectedRoute>} />
          <Route path="/tramites/*" element={<ProtectedRoute soloCiudadano={true}><NotFoundPage /></ProtectedRoute>} />
          <Route path="/medicamentos/historial" element={<ProtectedRoute soloCiudadano={true}><HistorialTomasPage /></ProtectedRoute>} />
          <Route path="/botiquin/historial" element={<ProtectedRoute soloCiudadano={true}><HistorialTomasPage /></ProtectedRoute>} />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      {mostrarFooter && <Footer />}
    </div>
  );
}

export default App;
