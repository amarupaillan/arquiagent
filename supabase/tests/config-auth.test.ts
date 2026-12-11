import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../scripts/local-db.ts";

// Lee supabase/config.toml por sección. Verifica login con email y contraseña y registro cerrado.
async function sections(): Promise<Map<string, Map<string, string>>> {
  const text = await readFile(join(SUPABASE_DIR, "config.toml"), "utf8");
  const out = new Map<string, Map<string, string>>();
  let current = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header?.[1]) {
      current = header[1];
      out.set(current, new Map());
      continue;
    }
    const kv = /^([A-Za-z_]+)\s*=\s*(.+)$/.exec(line);
    if (kv?.[1] && kv[2]) out.get(current)?.set(kv[1], kv[2].trim());
  }
  return out;
}

describe("supabase/config.toml: login con email y contraseña, sin registro abierto", () => {
  it("el proveedor de email (contraseña) está habilitado", async () => {
    const s = await sections();
    expect(s.get("auth.email")?.get("enabled")).toBe("true");
  });

  it("el registro abierto está deshabilitado en [auth]", async () => {
    const s = await sections();
    expect(s.get("auth")?.get("enable_signup")).toBe("false");
  });

  it("no usa la clave deprecada enable_signup dentro de [auth.email]", async () => {
    const s = await sections();
    expect(s.get("auth.email")?.has("enable_signup")).toBe(false);
  });

  it("no hay usuarios anónimos y la contraseña mínima es de 12 o más", async () => {
    const s = await sections();
    expect(s.get("auth")?.get("enable_anonymous_sign_ins")).toBe("false");
    expect(Number(s.get("auth")?.get("minimum_password_length"))).toBeGreaterThanOrEqual(12);
  });
});

describe("supabase/config.toml: Storage local (D35)", () => {
  it("Storage activo con límite global de 50 MiB por archivo", async () => {
    const s = await sections();
    expect(s.get("storage")?.get("enabled")).toBe("true");
    expect(s.get("storage")?.get("file_size_limit")).toBe('"50MiB"');
  });

  it("los buckets se configuran solo en migraciones (valen en local y en el proyecto remoto)", async () => {
    const s = await sections();
    expect([...s.keys()].filter((name) => name.startsWith("storage.buckets"))).toEqual([]);
  });
});

// La invitación no usa PKCE: con la plantilla por defecto la sesión llega en el fragmento de la URL,
// que el servidor no ve. La plantilla propia manda el token_hash a /auth/callback (W11).
describe("supabase/config.toml: plantilla de invitación", () => {
  it("registra la plantilla propia de invitación con asunto", async () => {
    const s = await sections();
    const invite = s.get("auth.email.template.invite");
    expect(invite?.get("content_path")).toBe('"./supabase/templates/invite.html"');
    expect(invite?.get("subject")?.length ?? 0).toBeGreaterThan(2);
  });

  it("el enlace lleva el token_hash a /auth/callback y termina en /restablecer", async () => {
    const html = await readFile(join(SUPABASE_DIR, "templates", "invite.html"), "utf8");
    expect(html).toContain(
      'href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next=/restablecer"',
    );
    expect(html).not.toContain("ConfirmationURL");
  });
});
