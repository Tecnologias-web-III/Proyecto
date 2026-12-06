import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext";

export function AuthLoadingScreen({ error = "" }) {
  return (
    <div className="loading-screen" role={error ? "alert" : "status"} aria-live="polite">
      {error ? (
        <p>{error}</p>
      ) : (
        <>
          <span className="auth-loading-spinner" aria-hidden="true" />
          <p>Verificando cuenta y permisos institucionales…</p>
        </>
      )}
    </div>
  );
}

export function ProtectedRoute({ children, soloAdmin = false, soloCiudadano = false }) {
  const { user, loading, esAdmin } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (soloAdmin && !esAdmin) {
    return <Navigate to="/" replace />;
  }

  if (soloCiudadano && esAdmin) {
    return <Navigate to="/admin" replace />;
  }

  return children;
}