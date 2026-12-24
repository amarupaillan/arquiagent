/** Sus condiciones no dejan usar el material con fines comerciales sin un permiso escrito. */
const WRITTEN: ReadonlySet<string> = new Set(["truemfg.com"]);
export const needsWritten = (site: string): boolean => WRITTEN.has(site);

/** "Correo de Ana Soto, 5 de enero": con menos que esto no se puede ir a buscar el permiso. */
export const MIN_PERMISSION = 8;
