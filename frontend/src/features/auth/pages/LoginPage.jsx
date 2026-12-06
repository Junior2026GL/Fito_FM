import { useState } from "react";
import { useNavigate, useSearchParams, Navigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext.jsx";
import { login } from "../services/auth.service.js";
import { SnowEffect } from "../../../components/SnowEffect.jsx";
import { ChristmasScenery } from "../../../components/ChristmasScenery.jsx";
import { esTemporadaNavidena } from "../../../utils/temporada.js";
import { TwoFactorStep } from "../components/TwoFactorStep.jsx";
import { PasswordField, TextField } from "../../../components/DialogFields.jsx";
import { IconAlert, IconLogIn, IconShield, IconUser } from "../../../components/icons.jsx";
import logoGorra from "../../../assets/gorra.PNG";
import mascota from "../../../assets/animado_sin_fondo.png";

export const LoginPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, loginAction } = useAuth();
  const sessionExpired = searchParams.get("expired") === "1";

  const [form, setForm] = useState({ username: "", password: "" });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  // Con verificación en dos pasos: reto del segundo paso (todavía no hay sesión)
  const [challenge, setChallenge] = useState(null);

  // Si ya está autenticado, redirigir al inicio
  if (isAuthenticated) return <Navigate to="/" replace />;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  // El aviso de campo vacío lo muestra el navegador en su propio idioma; así se fija en español
  const avisoCampoVacio = {
    onInvalid: (e) => e.target.setCustomValidity("Completa este campo."),
    onInput: (e) => e.target.setCustomValidity("")
  };

  // Se reemplaza el historial: "atrás" no debe volver al login estando dentro
  const startSession = (result) => {
    loginAction(result);
    navigate("/", { replace: true });
  };

  const backToCredentials = (notice) => {
    setChallenge(null);
    setError(notice);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const username = form.username.trim();

    setLoading(true);

    try {
      const result = await login({ ...form, username });
      if (result.twoFactorRequired) {
        setForm({ username, password: "" });
        setChallenge(result.challenge);
      } else {
        startSession(result);
      }
    } catch (err) {
      const status = err.response?.status;
      if (status === 400) {
        setError({
          title: "Revisa tus datos",
          text: "El usuario o la contraseña no tienen un formato válido. Verifícalos e inténtalo de nuevo."
        });
      } else if (status === 401) {
        setError({
          title: "No pudimos iniciar tu sesión",
          text: err.response?.data?.message || "Usuario o contraseña incorrectos."
        });
      } else if (!err.response) {
        setError({
          title: "Sin conexión con el servidor",
          text: "Revisa tu conexión a internet e inténtalo de nuevo."
        });
      } else {
        setError({
          title: "No fue posible iniciar sesión",
          text: err.response?.data?.message || "Inténtalo de nuevo en unos minutos."
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const year = new Date().getFullYear();
  const navidad = esTemporadaNavidena();

  return (
    <div className="login-layout">
      {navidad && (
        <>
          <SnowEffect />
          <ChristmasScenery />
        </>
      )}
      <div className="login-shell">
      {/* Lado izquierdo – branding */}
      <aside className="login-brand-side">
        <div className="login-deco login-deco-1" />
        <div className="login-deco login-deco-2" />
        <div className="login-deco login-deco-3" />

        <div className="login-mascot-stage">
          <img className="login-mascot" src={mascota} alt="Mascota La Gorra Azul" />
          {/* 23 segmentos, uno por casilla de la papeleta, que se encienden de izquierda a derecha */}
          <div className="login-mascot-bar" aria-hidden="true">
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} style={{ "--i": i }} />
            ))}
          </div>
        </div>
      </aside>

      {/* Lado derecho – formulario */}
      <div className="login-form-side">
        <div className="login-form-box">
          <div className="login-brandhead">
            <div className="login-logo-circle">
              <img src={logoGorra} alt="La Gorra Azul" className="login-outer-logo" />
            </div>
            {!challenge && (
              <>
                <h1 className="login-title">Bienvenido</h1>
                <p className="login-subtitle">Ingresa tus credenciales para continuar</p>
                {navidad && <div className="xmas-greeting login-xmas-greeting">🎄 ¡Feliz Navidad! ✨</div>}
              </>
            )}
          </div>

          {sessionExpired && !error && (
            <div className="dlg-note dlg-note-info login-notice" role="status">
              <IconAlert />
              <span>Tu sesión se cerró o expiró. Inicia sesión nuevamente.</span>
            </div>
          )}

          {error && (
            <div className="login-alert" role="alert">
              <span className="login-alert-icon"><IconAlert /></span>
              <div className="login-alert-body">
                <strong>{error.title}</strong>
                <span>{error.text}</span>
              </div>
            </div>
          )}

          {challenge ? (
            <TwoFactorStep
              challenge={challenge}
              onSuccess={startSession}
              onError={setError}
              onBack={backToCredentials}
            />
          ) : (
            <form className="login-form" onSubmit={handleSubmit}>
              <TextField
                id="username"
                name="username"
                label="Usuario"
                icon={IconUser}
                type="text"
                value={form.username}
                onChange={handleChange}
                placeholder="Ingresa tu usuario"
                autoComplete="username"
                autoFocus
                required
                {...avisoCampoVacio}
              />

              <PasswordField
                id="password"
                name="password"
                label="Contraseña"
                value={form.password}
                onChange={handleChange}
                autoComplete="current-password"
                placeholder="Ingresa tu contraseña"
                {...avisoCampoVacio}
                labelAction={
                  // Pendiente: todavía no hay flujo para recuperar la contraseña
                  <button type="button" className="login-forgot">
                    ¿Olvidaste tu contraseña?
                  </button>
                }
              />

              <button
                type="submit"
                className="btn btn-primary btn-full login-submit"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="spinner" /> Ingresando...
                  </>
                ) : (
                  <>
                    Iniciar sesión
                    <IconLogIn />
                  </>
                )}
              </button>
            </form>
          )}

          <p className="login-secure">
            <IconShield />
            <span>Acceso exclusivo para personal autorizado de La Gorra Azul.</span>
          </p>
        </div>

        <p className="login-form-foot">© {year} FITO · Todos los derechos reservados</p>
      </div>
      </div>
    </div>
  );
};
