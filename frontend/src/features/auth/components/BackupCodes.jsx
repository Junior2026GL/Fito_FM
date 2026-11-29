import { useState } from "react";
import { IconCopy } from "../../../components/icons.jsx";

const fileText = (codes, username) =>
  [
    "FITO - Códigos de respaldo",
    `Usuario: ${username}`,
    "Cada código sirve una sola vez. Guárdalos en un lugar seguro.",
    "",
    ...codes,
    ""
  ].join("\r\n");

/** Códigos de respaldo recién creados, con copiar, descargar y la confirmación de guardado. */
export const BackupCodes = ({ codes, username, saved, onSavedChange }) => {
  const [copyResult, setCopyResult] = useState("");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopyResult("Copiados");
    } catch {
      setCopyResult("No se pudo copiar. Selecciónalos o descárgalos.");
    }
  };

  const handleDownload = () => {
    const url = URL.createObjectURL(
      new Blob([fileText(codes, username)], { type: "text/plain;charset=utf-8" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "fito-codigos-de-respaldo.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="dlg-note" role="status">
        <span>
          <strong>Guárdalos ahora: no volverás a verlos.</strong> Si pierdes el teléfono, cada
          código te permite entrar una vez.
        </span>
      </div>

      <ul className="tfa-codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>

      <div className="dlg-tools">
        <button type="button" className="dlg-link-btn" onClick={handleCopy}>
          <IconCopy />
          Copiar
        </button>
        <button type="button" className="dlg-link-btn" onClick={handleDownload}>
          Descargar
        </button>
        <span className="dlg-hint" role="status">{copyResult}</span>
      </div>

      <label className="tfa-check">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => onSavedChange(event.target.checked)}
        />
        Ya guardé mis códigos
      </label>
    </>
  );
};
