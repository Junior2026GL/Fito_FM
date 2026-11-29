// Respuestas con secretos, códigos o tokens: no deben quedar en ninguna caché
export const noStore = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};
