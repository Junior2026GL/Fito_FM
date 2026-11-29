import * as repo from "./auditoria.repository.js";

export const logEvent = (data, executor) => repo.logEvent(data, executor);

export const listLogs = (query) => repo.findAll(query);
