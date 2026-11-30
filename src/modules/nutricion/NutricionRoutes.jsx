import { Navigate, Route, Routes } from "react-router-dom";
import CitasListPage from "./CitasListPage";
import CitaFormPage from "./CitaFormPage";
import ProgresoGaleriaPage from "./ProgresoGaleriaPage";
import MetasHidratacionPage from "./MetasHidratacionPage";
import NotificacionesCenter from "./NotificacionesCenter";
import CitasPdfView from "./CitasPdfView";
import { useNutricionBasePath } from "./NutricionNav";

export default function NutricionRoutes() {
  const basePath = useNutricionBasePath();

  return (
    <Routes>
      <Route index element={<CitasListPage />} />
      <Route path="nueva" element={<CitaFormPage />} />
      <Route path="editar/:citaId" element={<CitaFormPage />} />
      <Route path="progreso" element={<ProgresoGaleriaPage />} />
      <Route path="hidratacion" element={<MetasHidratacionPage />} />
      <Route path="notificaciones" element={<NotificacionesCenter />} />
      <Route path="reporte-pdf" element={<CitasPdfView />} />
      <Route path="*" element={<Navigate to={basePath} replace />} />
    </Routes>
  );
}
