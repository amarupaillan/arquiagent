import type { Database } from "../database.types";
import type { LevantaSchema } from "./levanta";

// database.types.ts (W09) se genera sin `Relationships` ni `Functions`, que supabase-js 2.120 exige
// para tipar las consultas (sin ellas, select() devuelve `never`). Esta envoltura agrega solo esas
// claves vacías y no cambia ninguna fila ni columna. Pendiente: que el generador de W09 las emita.
type Tables = Database["public"]["Tables"];

type TablesWithRelationships = {
  [K in keyof Tables]: Tables[K] extends {
    Row: infer Row;
    Insert: infer Insert;
    Update: infer Update;
  }
    ? { Row: Row; Insert: Insert; Update: Update; Relationships: [] }
    : never;
};

export type AppDatabase = {
  public: {
    Tables: TablesWithRelationships;
    Views: Record<never, never>;
    Functions: Record<never, never>;
    Enums: Database["public"]["Enums"];
    CompositeTypes: Record<never, never>;
  };
  levanta: LevantaSchema;
};
