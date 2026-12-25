/**
 * Deja correr con `node` los archivos que solo conocía Next: sin extensión en sus importaciones y con
 * `server-only`. Se importa antes que ellos.
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(name, context, next) {
    if (name === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    try {
      return next(name, context);
    } catch (error) {
      if (!/^\.{1,2}\//.test(name) || /\.\w+$/.test(name)) throw error;
      return next(`${name}.ts`, context);
    }
  },
});
