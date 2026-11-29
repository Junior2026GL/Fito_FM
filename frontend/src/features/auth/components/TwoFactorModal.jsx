import { useEffect, useState } from "react";
import QRCode from "qrcode";

import { useAuth } from "../context/AuthContext.jsx";
import {
  disableTwoFactor,
  enableTwoFactor,
  getTwoFactorStatus,
  setupTwoFactor
} from "../services/auth.service.js";
import { Dialog, DialogError, DialogSection } from "../../../components/Dialog.jsx";
import { PasswordField, TextField } from "../../../components/DialogFields.jsx";
import { IconCheckCircle, IconCopy, IconKey, IconShield } from "../../../components/icons.jsx";
import { BackupCodes } from "./BackupCodes.jsx";

const TOTAL_BACKUP_CODES = 8;
const LOW_BACKUP_CODES = 2;

const UNSAVED_CODES_WARNING = {
  title: "¿Cerrar sin guardar tus códigos?",
  text: "No podrás volver a verlos.",
  cancelLabel: "Volver",
  confirmLabel: "Cerrar igual"
};

const formatDate = (value) =>
  new Date(value).toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" });

// En grupos de 4 se escribe a mano con menos errores
const groupSecret = (secret) => secret.match(/.{1,4}/g).join(" ");

const errorMessage = (err, fallback) =>
  err.response?.data?.message ??
  (err.response ? fallback : "Sin conexión con el servidor. Inténtalo de nuevo.");

const Footer = ({ onCancel, cancelLabel = "Cancelar", children }) => (
  <div className="dlg-footer">
    <button type="button" className="dlg-btn dlg-btn-secondary" onClick={onCancel}>
      {cancelLabel}
    </button>
    {children}
  </div>
);

const backupCodesHint = (remaining) => {
  if (remaining > LOW_BACKUP_CODES) {
    return "Sirven para entrar si no tienes tu teléfono. Cada uno funciona una sola vez.";
  }
  const warning = remaining === 0 ? "No te queda ninguno." : "Te quedan pocos.";
  return `${warning} Para obtener códigos nuevos, desactiva la verificación y vuelve a activarla.`;
};

/** Resumen cuando ya está activa: desde cuándo y cuántos códigos de respaldo quedan. */
const ActiveSummary = ({ enabledAt, remaining }) => (
  <>
    <div className="tfa-status">
      <span className="tfa-status-icon"><IconShield /></span>
      <h3 className="tfa-status-title">Tu cuenta está protegida</h3>
      <p className="tfa-status-date">Activa desde el {formatDate(enabledAt)}</p>
    </div>

    <div className={`tfa-card${remaining <= LOW_BACKUP_CODES ? " is-low" : ""}`}>
      <div className="tfa-card-head">
        <span className="tfa-card-icon"><IconKey /></span>
        <h4 className="tfa-card-title">Códigos de respaldo</h4>
        <span className="tfa-card-count">
          <strong>{remaining}</strong> de {TOTAL_BACKUP_CODES}
        </span>
      </div>
      {/* Un segmento por código; el texto de arriba ya dice la cantidad */}
      <div className="tfa-meter" aria-hidden="true">
        {Array.from({ length: TOTAL_BACKUP_CODES }, (_, index) => (
          <span key={index} className={index < remaining ? "is-available" : ""} />
        ))}
      </div>
      <p className="tfa-card-text">{backupCodesHint(remaining)}</p>
    </div>
  </>
);

/** Activar y desactivar la verificación en dos pasos desde el menú del usuario. */
export const TwoFactorModal = ({ onClose }) => {
  const { user, updateToken } = useAuth();
  // loading | unavailable | start | scan | codes | active | disable | disabled | failed
  const [view, setView] = useState("loading");
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [backupCodes, setBackupCodes] = useState([]);
  const [saved, setSaved] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);

  const unsavedCodes = view === "codes" && !saved;

  useEffect(() => {
    let cancelled = false;

    getTwoFactorStatus()
      .then((result) => {
        if (cancelled) return;
        setStatus(result);
        if (!result.available) setView("unavailable");
        else setView(result.enabled ? "active" : "start");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err, "No se pudo consultar la verificación en dos pasos"));
        setView("failed");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // El navegador avisa si se intenta cerrar o recargar sin haber guardado los códigos
  useEffect(() => {
    if (!unsavedCodes) return undefined;

    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsavedCodes]);

  const goTo = (nextView) => {
    setError("");
    setPassword("");
    setCode("");
    setView(nextView);
  };

  const run = async (action, fallback) => {
    setError("");
    setBusy(true);

    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const handleStart = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await setupTwoFactor({ password });
      // El QR se dibuja en el navegador: el secreto no se envía a ningún otro servicio
      const qr = await QRCode.toDataURL(result.otpauthUri, { width: 400, margin: 2 });
      setSetup({ ...result, qr });
      goTo("scan");
    }, "No se pudo iniciar la activación");
  };

  const handleEnable = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await enableTwoFactor({ code: code.trim() });
      // Las demás sesiones ya se cerraron: esta sigue con el token nuevo
      updateToken(result.token);
      setBackupCodes(result.backupCodes);
      setSetup(null);
      goTo("codes");
    }, "No se pudo activar la verificación en dos pasos");
  };

  const handleDisable = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await disableTwoFactor({ password, code: code.trim() });
      updateToken(result.token);
      goTo("disabled");
    }, "No se pudo desactivar la verificación en dos pasos");
  };

  const handleCopyKey = async () => {
    try {
      await navigator.clipboard.writeText(setup.secret);
      setKeyCopied(true);
    } catch {
      setError("No se pudo copiar. Selecciona la clave y cópiala.");
    }
  };

  const closeWarning = () => {
    if (unsavedCodes) return UNSAVED_CODES_WARNING;
    // En el resto de pantallas con datos escritos se usa la confirmación normal
    return ["start", "scan", "disable"].includes(view) ? undefined : false;
  };

  const renderView = () => {
    switch (view) {
      case "loading":
        return (
          <div className="dlg-body">
            <p className="tfa-text" role="status">Cargando...</p>
          </div>
        );

      case "failed":
      case "unavailable":
        return (
          <>
            <div className="dlg-body">
              <DialogError
                message={
                  view === "failed"
                    ? error
                    : "La verificación en dos pasos no está disponible porque falta configurar el servidor. Avisa al administrador."
                }
              />
            </div>
            <Footer onCancel={onClose} cancelLabel="Cerrar" />
          </>
        );

      case "start":
        return (
          <form className="dlg-form" onSubmit={handleStart}>
            <div className="dlg-body">
              <DialogError message={error} />
              <p className="tfa-text">
                Además de tu contraseña, al iniciar sesión se te pedirá un código de una app como
                Google Authenticator, Microsoft Authenticator o Authy.
              </p>
              <PasswordField
                id="tfa-password"
                name="password"
                label="Confirma tu contraseña"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
              />
            </div>
            <Footer onCancel={onClose}>
              <button type="submit" className="dlg-btn dlg-btn-primary" disabled={busy}>
                {busy ? "Un momento..." : "Continuar"}
              </button>
            </Footer>
          </form>
        );

      case "scan":
        return (
          <form className="dlg-form" onSubmit={handleEnable}>
            <div className="dlg-body">
              <DialogError message={error} />
              <DialogSection>1. Agrega la cuenta en tu app</DialogSection>
              <p className="tfa-text">Escanea este código QR con la app de autenticación.</p>
              <img className="tfa-qr" src={setup.qr} alt="Código QR para la app de autenticación" />

              <div className="tfa-secret">
                <span className="dlg-hint">O escribe esta clave en la app (tipo: basada en tiempo)</span>
                <code>{groupSecret(setup.secret)}</code>
                <div className="dlg-tools">
                  <button type="button" className="dlg-link-btn" onClick={handleCopyKey}>
                    <IconCopy />
                    {keyCopied ? "Clave copiada" : "Copiar clave"}
                  </button>
                  <a className="dlg-link-btn" href={setup.otpauthUri}>
                    Abrir en mi app (desde el teléfono)
                  </a>
                </div>
              </div>

              <DialogSection>2. Confirma el código</DialogSection>
              <TextField
                id="tfa-code"
                name="code"
                label="Código de 6 dígitos"
                icon={IconShield}
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{3} ?[0-9]{3}"
                title="Escribe los 6 dígitos que muestra tu app"
                maxLength={7}
                placeholder="••••••"
                required
              />
            </div>
            <Footer onCancel={onClose}>
              <button type="submit" className="dlg-btn dlg-btn-primary" disabled={busy}>
                {busy ? "Activando..." : "Activar"}
              </button>
            </Footer>
          </form>
        );

      case "codes":
        return (
          <>
            <div className="dlg-body">
              <BackupCodes
                codes={backupCodes}
                username={user?.username}
                saved={saved}
                onSavedChange={setSaved}
              />
            </div>
            <div className="dlg-footer">
              <button type="button" className="dlg-btn dlg-btn-primary" onClick={onClose} disabled={!saved}>
                Terminar
              </button>
            </div>
          </>
        );

      case "active":
        return (
          <>
            <div className="dlg-body">
              <ActiveSummary
                enabledAt={status.enabledAt}
                remaining={status.backupCodesRemaining}
              />
            </div>
            {/* Desactivar queda aparte y sin relleno: no es la acción habitual */}
            <div className="dlg-footer tfa-footer-split">
              <button type="button" className="dlg-btn tfa-btn-disable" onClick={() => goTo("disable")}>
                Desactivar
              </button>
              <button type="button" className="dlg-btn dlg-btn-primary" onClick={onClose}>
                Listo
              </button>
            </div>
          </>
        );

      case "disable":
        return (
          <form className="dlg-form" onSubmit={handleDisable}>
            <div className="dlg-body">
              <DialogError message={error} />
              <p className="tfa-text">
                Tu cuenta quedará protegida solo con la contraseña y se cerrarán tus demás sesiones.
              </p>
              <PasswordField
                id="tfa-disable-password"
                name="password"
                label="Contraseña"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
              />
              <TextField
                id="tfa-disable-code"
                name="code"
                label="Código de la app o de respaldo"
                icon={IconShield}
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                minLength={6}
                maxLength={12}
                required
              />
            </div>
            <Footer onCancel={() => goTo("active")} cancelLabel="Volver">
              <button type="submit" className="dlg-btn dlg-btn-danger" disabled={busy}>
                {busy ? "Desactivando..." : "Desactivar"}
              </button>
            </Footer>
          </form>
        );

      default:
        return (
          <>
            <div className="dlg-body dlg-success">
              <span className="dlg-success-icon"><IconCheckCircle /></span>
              <h3 className="dlg-success-title">Desactivada</h3>
              <p className="dlg-success-text">
                Para entrar ya solo se pedirá tu usuario y contraseña.
              </p>
            </div>
            <div className="dlg-footer">
              <button type="button" className="dlg-btn dlg-btn-primary" onClick={onClose}>
                Entendido
              </button>
            </div>
          </>
        );
    }
  };

  return (
    <Dialog
      icon={IconShield}
      title="Verificación en dos pasos"
      subtitle="Un código de tu teléfono al iniciar sesión"
      onClose={onClose}
      closeWarning={closeWarning()}
    >
      {renderView()}
    </Dialog>
  );
};
