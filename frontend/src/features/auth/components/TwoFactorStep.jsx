import { useState } from "react";

import { loginSecondStep } from "../services/auth.service.js";
import { TextField } from "../../../components/DialogFields.jsx";
import { IconLogIn, IconShield } from "../../../components/icons.jsx";

/**
 * Segundo paso del login: código de la app o de respaldo.
 * - onError muestra (o limpia) el aviso sin salir de este paso.
 * - onBack regresa al usuario y contraseña, con un aviso opcional.
 */
export const TwoFactorStep = ({ challenge, onSuccess, onError, onBack }) => {
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    onError(null);
    setLoading(true);

    try {
      onSuccess(await loginSecondStep({ challenge, code: code.trim() }));
    } catch (err) {
      const status = err.response?.status;
      const message = err.response?.data?.message;

      if (status === 400) {
        setCode("");
        onError({ title: "Código no válido", text: message || "Revísalo e inténtalo de nuevo." });
      } else if (status === 401 || status === 429) {
        // El reto venció o la cuenta se bloqueó: hay que empezar otra vez
        onBack({ title: "No fue posible iniciar sesión", text: message });
      } else if (!err.response) {
        onError({
          title: "Sin conexión con el servidor",
          text: "Revisa tu conexión a internet e inténtalo de nuevo."
        });
      } else {
        onError({
          title: "No fue posible iniciar sesión",
          text: message || "Inténtalo de nuevo en unos minutos."
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleMethod = () => {
    setUseBackup((value) => !value);
    setCode("");
    onError(null);
  };

  const invalidMessage = useBackup
    ? "Escribe el código de respaldo (XXXXX-XXXXX)."
    : "Escribe los 6 dígitos que muestra tu app.";

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <p className="login-2fa-intro">
        {useBackup
          ? "Escribe uno de los códigos de respaldo que guardaste. Cada uno sirve una sola vez."
          : "Escribe el código de 6 dígitos que muestra tu app de autenticación."}
      </p>

      {/* La clave fuerza un campo nuevo (y con el foco) al cambiar de método */}
      <TextField
        key={useBackup ? "backup" : "app"}
        id="two-factor-code"
        name="code"
        label={useBackup ? "Código de respaldo" : "Código de verificación"}
        icon={IconShield}
        type="text"
        value={code}
        onChange={(event) => {
          event.target.setCustomValidity("");
          setCode(event.target.value);
        }}
        onInvalid={(event) => event.target.setCustomValidity(invalidMessage)}
        placeholder={useBackup ? "•••••-•••••" : "••••••"}
        autoComplete="one-time-code"
        inputMode={useBackup ? "text" : "numeric"}
        autoCapitalize={useBackup ? "characters" : "off"}
        spellCheck={false}
        pattern={useBackup ? undefined : "[0-9]{3} ?[0-9]{3}"}
        minLength={useBackup ? 10 : 6}
        maxLength={useBackup ? 12 : 7}
        autoFocus
        required
      />

      <button type="submit" className="btn btn-primary btn-full login-submit" disabled={loading}>
        {loading ? (
          <>
            <span className="spinner" /> Verificando...
          </>
        ) : (
          <>
            Verificar
            <IconLogIn />
          </>
        )}
      </button>

      <div className="login-2fa-actions">
        <button type="button" className="login-forgot" onClick={() => onBack(null)}>
          Volver
        </button>
        <button type="button" className="login-forgot" onClick={toggleMethod}>
          {useBackup ? "Usar el código de la app" : "Usar código de respaldo"}
        </button>
      </div>
    </form>
  );
};
