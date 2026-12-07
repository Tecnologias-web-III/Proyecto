import { Navigate, Route, Routes } from "react-router-dom";
import MedicamentosListPage from "./MedicamentosListPage";
import MedicamentoFormPage from "./MedicamentoFormPage";
import FichaEmergenciaPage from "./FichaEmergenciaPage";
import FarmaciasMapaPage from "./FarmaciasMapaPage";
import MedicamentosPdfView from "./MedicamentosPdfView";
import { useMedBasePath } from "./MedicamentosNav";

export default function MedicamentosRoutes() {
  const base = useMedBasePath();

  return (
    <Routes>
      <Route index element={<MedicamentosListPage />} />
      <Route path="nuevo" element={<MedicamentoFormPage />} />
      <Route path="editar/:medId" element={<MedicamentoFormPage />} />
      <Route path="ficha" element={<FichaEmergenciaPage />} />
      <Route path="farmacias" element={<FarmaciasMapaPage />} />
      <Route path="reporte-pdf" element={<MedicamentosPdfView />} />
      <Route path="*" element={<Navigate to={base} replace />} />
    </Routes>
  );
} 