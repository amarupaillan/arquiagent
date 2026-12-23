import { describe, expect, it } from "vitest";
import {
  classifyEquipment,
  defaultSize,
  EQUIPMENT_KINDS,
  type EquipmentKind,
} from "../../src/equipment.ts";
import { equipment, LABELS } from "./helpers.ts";

describe("classifyEquipment", () => {
  it.each(Object.entries(LABELS))("%s: %s", (kind, label) => {
    expect(classifyEquipment(equipment(label))).toBe(kind);
  });

  it.each<[string, EquipmentKind]>([
    ["COCINA INDUSTRIAL 4 PLATOS", "range"],
    ["Cocinas a gas", "range"],
    ["anafe 2 platos", "range"],
    ["campanas", "hood"],
    ["campana sobre cocina", "hood"],
    ["lavaplatos", "sink"],
    ["Lavafondo doble", "sink"],
    ["lavavajilla bajo mesón", "dishwasher"],
    ["refrigeradores", "refrigerator"],
    ["refrigerador vertical con freezer", "refrigerator"],
    ["freezer horizontal", "freezer"],
    ["meson", "counter"],
    ["mesones de apoyo", "counter"],
    ["mesón de cocina", "counter"],
    ["mesón refrigerado 3 puertas", "refrigerated_counter"],
    ["horno de convección", "convection_oven"],
    ["hornos combinados", "combi_oven"],
    ["horno pizzero", "convection_oven"],
    ["horno microondas", "unknown"],
    ["freidoras 2 canastillos", "fryer"],
    ["plancha churrasquera", "griddle"],
    ["parrillas", "grill"],
    ["repisas", "wall_shelf"],
    ["repisa sobre mesón", "wall_shelf"],
    ["estanterias", "shelving"],
    ["vitrina refrigerada", "display_case"],
    ["maquina de hielos", "ice_machine"],
    ["batidora 20 litros", "mixer"],
    ["bano maria", "bain_marie"],
    ["carros bandejeros", "tray_trolley"],
    ["basureros", "bin"],
    ["abatidor de temperatura 5 bandejas", "blast_chiller"],
    ["congelador rápido", "blast_chiller"],
    ["Blast Chiller", "blast_chiller"],
    ["descalcificador", "water_softener"],
    ["suavizador de agua", "water_softener"],
    ["lavavajillas con ablandador", "dishwasher"],
    ["purificador de agua", "water_filter"],
    ["osmosis inversa", "water_filter"],
    ["filtro de aceite", "unknown"],
    ["filtro de campana", "hood"],
    ["repisa lisa", "wall_shelf"],
    ["repisa mural de alambre", "wire_wall_shelf"],
    ["repisa sobre la rejilla", "wall_shelf"],
    ["repisa sobre mesón", "wall_shelf"],
    ["repisa de pie", "shelving"],
    ["repisa de pie de rejilla", "wire_shelving"],
    ["repisa de rejilla de pie", "wire_shelving"],
    ["estante de alambre", "wire_shelving"],
    ["rack de rejilla", "wire_shelving"],
    ["repisa con patas", "shelving"],
    ["Repisa sobre mesón con patas", "wall_shelf"],
    ["Repisa para horno de piso", "wall_shelf"],
    ["Repisa sobre freidora de piso", "wall_shelf"],
    ["Repisa bajo mesón de pie", "wall_shelf"],
    ["Repisa para rejillas", "wall_shelf"],
    ["repisa de rejilla sobre mesón con patas", "wire_wall_shelf"],
    ["ablandador de carne", "unknown"],
    ["suavizador de carnes", "unknown"],
    ["equipo raro", "unknown"],
  ])("%s is %s", (label, kind) => {
    expect(classifyEquipment(equipment(label))).toBe(kind);
  });

  it("falls back to the category, in the plan's English or in Spanish", () => {
    const of = (category: string) => classifyEquipment(equipment("equipo 1", { category }));
    expect(of("range")).toBe("range");
    expect(of("hood")).toBe("hood");
    expect(of("wash")).toBe("sink");
    expect(of("cold")).toBe("refrigerator");
    expect(of("campana")).toBe("hood");
    expect(of("tray_trolley")).toBe("tray_trolley");
    expect(of("constructor")).toBe("unknown");
  });

  it("trusts the label over a broader category", () => {
    expect(classifyEquipment(equipment("mesa refrigerada", { category: "cold" }))).toBe(
      "refrigerated_counter",
    );
  });
});

describe("defaultSize", () => {
  it("has a usable display size for every kind", () => {
    for (const kind of EQUIPMENT_KINDS) {
      const size = defaultSize(kind);
      expect(size.height).toBeGreaterThan(0);
      expect(size.base_z).toBeGreaterThanOrEqual(0);
      if (size.mount === "floor") expect(size.base_z).toBe(0);
    }
    expect(defaultSize("counter").height).toBe(900);
    expect(defaultSize("hood")).toMatchObject({ base_z: 2000, mount: "wall" });
  });
});
