-- =============================================================
--  fito_fm – Migración 013: verificación en dos pasos y bloqueo por intentos
--  Ejecuta este script directamente en la base de datos
--  (ejecútalo UNA sola vez: si las columnas o tablas ya existen dará error)
--  IMPORTANTE: ejecútalo ANTES de desplegar el backend nuevo.
-- =============================================================

-- 1. Bloqueo por intentos fallidos
ALTER TABLE users
  ADD COLUMN failed_login_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER token_version,
  ADD COLUMN locked_until DATETIME NULL AFTER failed_login_attempts;

-- 2. Estado del 2FA (una fila por usuario)
CREATE TABLE user_two_factor (
  user_id BIGINT UNSIGNED NOT NULL,
  secret_encrypted VARCHAR(255) NOT NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_used_step BIGINT UNSIGNED NULL,
  setup_expires_at DATETIME NULL,
  challenge_hash CHAR(64) NULL,
  challenge_expires_at DATETIME NULL,
  challenge_token_version INT UNSIGNED NULL,
  enabled_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_two_factor_challenge (challenge_hash),
  CONSTRAINT fk_two_factor_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Códigos de respaldo (solo se guarda su HMAC)
CREATE TABLE user_two_factor_backup_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_backup_code (user_id, code_hash),
  CONSTRAINT fk_backup_code_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
