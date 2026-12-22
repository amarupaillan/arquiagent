import type { Command, PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { type CheckInput, judge } from "../../lib/understand/check.ts";
import type { Selected } from "../../lib/understand/types.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

/** Dos puertas más (p8 a la izquierda, p9 a la derecha) y una cocina con números en el nombre. */
function doc(): PlanDoc {
  const plan = kitchen();
  plan.openings.p8 = { id: "p8", wall_id: "w5", offset: 300, width: 800, type: "door" };
  plan.openings.p9 = { id: "p9", wall_id: "w5", offset: 2500, width: 800, type: "door" };
  delete plan.openings.p1;
  plan.equipment.e4 = {
    ...plan.equipment.e2!,
    id: "e4",
    label: "cocina 6 quemadores",
    position: { x: 2700, y: 3900 },
  };
  return plan;
}
const TYPES = { e: "equipment", p: "opening", v: "opening", w: "wall", s: "soffit" } as const;
const pick = (id: string): Selected => ({ id, type: TYPES[id[0] as keyof typeof TYPES] });

const check = (
  said: string,
  commands: object | object[],
  selected: string[] = ["e2"],
  more: Partial<CheckInput> = {},
) =>
  judge([commands].flat() as Command[], {
    doc: doc(),
    view: PLAN_VIEW,
    said,
    selected: selected.map(pick),
    lessons: [],
    ...more,
  });
type Row = [said: string, command: object | object[], selected?: string[]];
const good = (rows: Row[]) =>
  it.each(rows)("sirve: «%s» %j", (said, command, selected) => {
    expect(check(said, command, selected)).toEqual({ problems: [], ask: null });
  });
const bad = (rows: Row[]) =>
  it.each(rows)("NO sirve: «%s» %j", (said, command, selected) => {
    expect(check(said, command, selected).problems).not.toEqual([]);
  });

const move = (direction: string, mm: number, id = "e2") => ({ verb: "move_by", id, direction, mm });
const erase = (id: string) => ({ verb: "delete", id });
const turn = (by_deg: number, id = "e2") => ({ verb: "rotate", id, by_deg });
const size = (dimension: string, mm: number, id = "e2") => ({ verb: "resize", id, dimension, mm });
const corner = (where?: string) => ({
  verb: "snap_to",
  id: "e2",
  target: { kind: "corner", ...(where ? { where } : {}) },
});
const wall = (wall_id: string, more = {}) => ({
  verb: "snap_to",
  id: "e2",
  target: { kind: "wall", wall_id },
  ...more,
});
const beside = (id: string, more = {}) => ({
  verb: "snap_to",
  id: "e2",
  target: { kind: "piece", id },
  ...more,
});
const ceiling = (h: number, space_id?: string) => ({
  verb: "set_ceiling",
  h,
  ...(space_id ? { space_id } : {}),
});

describe("qué pieza", () => {
  bad([
    ["borra la puerta", erase("p9"), []],
    ["borra la puerta", erase("p9"), ["p8"]],
    ["borra la campana", erase("e2")],
    ["borra la silla", erase("e2")],
    ["borra el pilar de la derecha", erase("e2")],
    ["bórrala", erase("e3")],
    ["bórrala", erase("e2"), ["e2", "e3"]],
    ["borra la otra puerta", erase("p8"), ["p8"]],
    ["borra la puerta de la izquierda", erase("p9"), []],
    ["corre la campana 50 a la derecha", move("right", 500, "e2")],
    ["arrima el mesón a la campana", { ...beside("e2"), id: "e3" }, []],
    ["borra el mesón y corre la campana 30 a la izquierda", move("left", 300, "e2"), []],
    [
      "borra el mesón y corre la campana 30 a la izquierda",
      [erase("e3"), move("left", 300, "e2")],
      [],
    ],
    ["corre la campana 50 a la derecha y gírala 90", [move("right", 500, "e3"), turn(90, "e2")]],
  ]);
  good([
    ["borra la puerta", erase("p8"), ["p8"]],
    ["borra la otra puerta", erase("p9"), ["p8"]],
    ["borra la puerta de la izquierda", erase("p8"), []],
    ["borra las puertas", [erase("p8"), erase("p9")], []],
    ["borra la cocina", erase("e4"), []],
    ["borra la cocina de 6 quemadores", erase("e4"), []],
    ["borra el refrigerador", erase("e1"), []],
    ["bórrala", erase("e2")],
    ["borra esa cosa", erase("e2")],
    ["corre el muro nuevo 20 a la izquierda", move("left", 200, "w7"), []],
    ["ya, y ahora la campana córrela 15 a la izquierda", move("left", 150, "e3")],
    ["al mesón súbele 10", move("up", 100)],
    [
      "borra el mesón y corre la campana 30 a la izquierda",
      [erase("e2"), move("left", 300, "e3")],
      [],
    ],
    ["corre la campana 50 a la derecha y gírala 90", [move("right", 500, "e3"), turn(90, "e3")]],
  ]);

  it("con dos puertas pregunta cuál, y cada opción dice qué puerta es", () => {
    const { ask } = check("borra la puerta", erase("p9"), []);
    expect(ask?.commands).toEqual([erase("p8"), erase("p9")]);
  });

  it("un lado dentro del nombre de otra pieza no la nombra", () => {
    const plan = doc();
    plan.equipment.e7 = { ...plan.equipment.e2!, id: "e7", label: "mesón de la derecha" };
    const input = { doc: plan, selected: [pick("e3")] };
    const said = "córrela 50 cm a la derecha";
    expect(check(said, move("right", 500, "e7"), [], input).problems).not.toEqual([]);
    expect(check(said, move("right", 500, "e3"), [], input).problems).toEqual([]);
    const named = "corre el mesón de la derecha 50 cm a la izquierda";
    expect(check(named, move("left", 500, "e7"), [], input).problems).toEqual([]);
    expect(check(named, move("left", 500, "e2"), [], input).problems).not.toEqual([]);
  });
});

describe("qué hacer", () => {
  bad([
    ["no borres la campana", erase("e3")],
    ["no la borres", erase("e2")],
    ["no quiero que borres la campana", erase("e3")],
    ["sin borrar la campana", erase("e3")],
    ["en vez de borrarla, córrela 50 a la derecha", erase("e2")],
    ["no la borres, córrela 50 a la derecha", erase("e2")],
    ["no la muevas 50, muévela 40 a la derecha", move("right", 500)],
    ["no la corras 50 a la derecha", move("right", 500)],
    ["corre la campana 50 cm a la derecha", erase("e3")],
    ["corre la campana 50 cm a la derecha", turn(50, "e3")],
    ["quítale 10 al fondo", erase("e2")],
    ["saca la campana 20 a la derecha", erase("e3")],
    ["corre ese muro", { verb: "set_state", id: "w1", state: "demolish" }, ["w1"]],
    ["bota ese muro", { verb: "set_state", id: "w1", state: "new" }, ["w1"]],
    ["cámbiala por un horno", { verb: "replace", id: "e2", label: "refrigerador" }],
    [
      "cambia el refrigerador por un horno",
      { verb: "replace", id: "e1", label: "refrigerador" },
      [],
    ],
    ["córrela 50 a la derecha", { verb: "replace", id: "e2", label: "derecha" }],
    ["redondéale el canto", { verb: "set_edge", id: "s1", edge: "chamfer" }, ["s1"]],
    ["céntrala con la campana", { ...beside("e3"), gap: 500 }],
    ["20 más ancha a la derecha", move("right", 200)],
  ]);
  good([
    ["no la muevas 50, muévela 40 a la derecha", move("right", 400)],
    ["no, córrela 50 a la derecha", move("right", 500)],
    ["no la borres, córrela 50 a la derecha", move("right", 500)],
    ["en vez de borrarla, córrela 50 a la derecha", move("right", 500)],
    ["sácame la campana", erase("e3")],
    ["saca la campana 20 a la derecha", move("right", 200, "e3")],
    ["bota esta muralla", { verb: "set_state", id: "w1", state: "demolish" }, ["w1"]],
    ["cámbiala por un horno convector", { verb: "replace", id: "e2", label: "horno convector" }],
    ["redondéale el canto", { verb: "set_edge", id: "s1", edge: "round" }, ["s1"]],
    ["córtale el borde a 45", { verb: "set_edge", id: "s1", edge: "chamfer" }, ["s1"]],
    ["céntrala con la campana", { verb: "align", id: "e2", with_id: "e3", axis: "center" }],
  ]);
});

describe("hacia qué lado", () => {
  bad([
    ["gírala 45 grados a la izquierda", turn(45)],
    ["gírala 45 grados a la derecha", turn(-45)],
    ["gírala 45 grados", turn(45)],
    ["gírala 45 grados contra el reloj", turn(45)],
    ["a la esquina de arriba a la izquierda", corner("bottom_right")],
    ["a la esquina de arriba a la izquierda", corner()],
    ["métela a la esquina", corner("top_left")],
    ["a la esquina de la izquierda", corner()],
    ["corre la campana 50 cm a la derecha, la que está sobre el mesón", move("left", 500, "e3")],
    ["córrela 50, la que está sobre el mesón", move("left", 500, "e3"), ["e3"]],
    ["ponla 50 a la derecha del muro", move("right", 500)],
    ["corre la puerta de la derecha 50", move("right", 500, "p9"), []],
    ["córrela 50 a la izquierda, perdón, a la derecha", move("left", 500)],
    ["más ancha hacia la derecha, 20", { ...size("width", 2000), keep: "right" }],
  ]);
  good([
    ["gírala 45 grados a la izquierda", turn(-45)],
    ["gírala 45 grados contra el reloj", turn(-45)],
    ["gírala 90", turn(90)],
    ["dale media vuelta", turn(180)],
    ["a la esquina de arriba a la izquierda", corner("top_left")],
    ["métela al rincón", corner()],
    ["corre la campana 50 cm a la derecha, la que está sobre el mesón", move("right", 500, "e3")],
    ["acércala 20 a la campana", move("right", 200)],
    ["aléjala 20 de la campana", move("left", 200)],
    ["corre la puerta de la derecha 50 a la izquierda", move("left", 500, "p9"), []],
    ["córrela 50 a la izquierda, perdón, a la derecha", move("right", 500)],
    ["más ancha hacia la derecha, 20", { ...size("width", 2000), keep: "left" }],
  ]);

  it("si no dijo hacia dónde girar, pregunta con los dos lados", () => {
    expect(check("gírala 45", turn(45)).ask?.commands).toEqual([turn(-45), turn(45)]);
  });
});

describe("contra qué", () => {
  bad([
    ["pégala al muro", wall("w3")],
    ["pégala al muro", wall("w1")],
    ["pégala al muro", beside("e3")],
    ["pégala al muro de la izquierda", wall("w2")],
    ["déjala a 60 del muro de la izquierda", wall("w6")],
    ["arrímala a la puerta", beside("p9")],
    ["arrímala a la campana", beside("e4")],
  ]);
  good([
    ["pégala al muro de la izquierda", wall("w6")],
    ["pégala al muro de la derecha", wall("w7")],
    ["déjala a 60 del muro de la izquierda", wall("w6", { gap: 600 })],
    ["arrímala a la campana", beside("e3")],
    ["arrímala a la cocina de 6 quemadores", beside("e4")],
    ["pégala a este muro", wall("w3"), ["e2", "w3"]],
  ]);

  it("«al muro» pregunta cuál, y nunca ofrece otra cosa", () => {
    const { ask } = check("pégala al muro", wall("w3"));
    expect(ask?.commands).toEqual(["w6", "w7", "w1", "w5"].map((id) => wall(id)));
  });
});

describe("los cielos", () => {
  bad([
    ["el cielo de la cocina a 2,40", ceiling(2400), []],
    ["el cielo de la cocina a 2,40", ceiling(2400, "r2"), []],
    ["el cielo a 2,40", ceiling(2400), []],
    ["la campana a 2,40", ceiling(2400), []],
  ]);
  good([
    ["el cielo de la cocina a 2,40", ceiling(2400, "r1"), []],
    ["el cielo de la bodega a 240", ceiling(2400, "r2"), []],
    ["todo el cielo a 2,40", ceiling(2400), []],
  ]);
});

describe("lo aprendido no es prueba de un número ni de un lado", () => {
  const taught = (said: string, command: object, ...lessons: string[]) =>
    check(said, command, ["e2"], { lessons }).problems;

  it("un número o un lado de una lección no se acepta", () => {
    const right = "córrela 50 a la derecha";
    expect(taught(right, move("right", 50_000), "El pasillo mide un metro")).not.toEqual([]);
    expect(taught(right, move("right", 700), "Los mesones tienen 70 cm de fondo")).not.toEqual([]);
    expect(
      taught("córrela 50", move("right", 500), "El lavado siempre va a la derecha"),
    ).not.toEqual([]);
    expect(taught("gírala", turn(90), "Siempre gira 90 grados")).not.toEqual([]);
  });

  it("solo una lección de unidades cambia la unidad", () => {
    const lesson = "Cuando dice un número sin unidad, son milímetros.";
    expect(taught("córrela 50 a la derecha", move("right", 50), lesson)).toEqual([]);
    expect(taught("córrela 50 a la derecha", move("right", 500), lesson)).not.toEqual([]);
    expect(taught("córrela 50 cm a la derecha", move("right", 500), lesson)).toEqual([]);
  });
});

describe("cambiar una medida", () => {
  // El mesón (e2) mide 1800 de ancho y 700 de fondo; la campana (e3), 1200 de ancho.
  bad([
    ["20 cm más ancha", size("width", 1000, "e3"), ["e3"]],
    ["que tenga 90 cm de ancho", size("width", 2100, "e3"), ["e3"]],
    ["que tenga 90 cm de ancho", size("depth", 900, "e3"), ["e3"]],
    ["20 más ancha", size("width", 200)],
    ["20 menos de ancho", size("width", 2000)],
    ["achícale 10 al fondo", size("depth", 800)],
    ["agrándala a 2 metros de ancho", size("width", 3800)],
    ["que tenga 90 de ancho no más", size("width", 2700)],
    ["agrándala 20", size("width", 2000)],
    ["súbele 10 al antepecho", size("sill", 1000, "v1"), ["v1"]],
  ]);
  good([
    ["20 cm más ancha", size("width", 1400, "e3"), ["e3"]],
    ["que tenga 90 cm de ancho", size("width", 900, "e3"), ["e3"]],
    ["20 menos de ancho", size("width", 1600)],
    ["achícale 10 al fondo", size("depth", 600)],
    ["agrándala a 2 metros de ancho", size("width", 2000)],
    ["que tenga 90 de ancho no más", size("width", 900)],
    ["ensánchala 20", size("width", 2000)],
    ["al doble de ancho", size("width", 3600)],
    ["2 metros de largo", size("width", 2000)],
    ["súbele 10 al antepecho", size("sill", 1200, "v1"), ["v1"]],
    ["que la cenefa baje 35", size("drop", 350, "s1"), ["s1"]],
    ["bájala 5 cm más", size("drop", 350, "s1"), ["s1"]],
    ["la puerta esa que sea de un metro", size("width", 1000, "p8"), ["p8"]],
  ]);

  it("una medida dudosa se pregunta, con una opción por unidad", () => {
    expect(check("córrela 300 a la derecha", move("right", 3000)).ask?.commands).toEqual([
      move("right", 300),
      move("right", 3000),
    ]);
    expect(check("ese muro es de 50 de espesor", size("thickness", 500, "w1"), ["w1"]).ask).toEqual(
      expect.objectContaining({
        commands: [size("thickness", 50, "w1"), size("thickness", 500, "w1")],
      }),
    );
  });
});

describe("contestando una pregunta", () => {
  const answer = (asked: string, said: string, command: object) =>
    check(said, command, ["e2"], { asked }).problems;

  it("lo que no repite sale de la pregunta, y un no es un no", () => {
    expect(answer("¿Cuánto corro el mesón a la derecha?", "50", move("right", 500))).toEqual([]);
    expect(answer("¿Cuánto corro el mesón a la derecha?", "50", move("left", 500))).not.toEqual([]);
    expect(
      answer("¿A la derecha o a la izquierda?", "a la izquierda, 50", move("right", 500)),
    ).not.toEqual([]);
    expect(answer("¿Quiere borrar el mesón?", "sí", erase("e2"))).toEqual([]);
    expect(answer("¿Quiere borrar el mesón?", "no", erase("e2"))).not.toEqual([]);
  });
});

describe("defectos que daban de más o de menos", () => {
  it("bajar una campana puede ser cambiarle la altura", () => {
    expect(check("baja la campana 10", move("down", 100, "e3"), []).problems).not.toEqual([]);
    expect(check("corre la campana 10 para abajo", move("down", 100, "e3"), []).problems).toEqual(
      [],
    );
    expect(check("baja el mesón 10", move("down", 100), []).problems).toEqual([]);
  });

  it("si dijo hacia qué lado crece, no puede crecer para los dos", () => {
    const wider = { verb: "resize", id: "v1", dimension: "width", mm: 2000 } as const;
    const said = "agranda la ventana 20 hacia la derecha";
    expect(check(said, wider, []).problems).not.toEqual([]);
    expect(check(said, { ...wider, keep: "left" }, []).problems).toEqual([]);
  });

  it("«baja la cenefa 10» la baja 10 más: nunca la deja más corta", () => {
    const drop = (mm: number) => ({ verb: "resize", id: "s1", dimension: "drop", mm }) as const;
    expect(check("baja la cenefa 10", drop(100), []).problems).not.toEqual([]);
    expect(check("baja la cenefa 10", drop(400), []).problems).toEqual([]);
    // 40 puede ser "hasta 40" o "40 más".
    expect(check("baja la cenefa 40", drop(400), []).ask?.commands).toEqual([drop(400), drop(700)]);
    expect(check("que la cenefa baje 40", drop(400), []).problems).toEqual([]);
  });

  it.each([
    "el refri arrímalo a la pared del fondo no perdón a la de la derecha",
    "arrima el refri al muro de arriba, perdón, al muro de la derecha",
  ])("«%s»: vale el último muro que dijo", (said) => {
    const against = (wall_id: string) =>
      ({ verb: "snap_to", id: "e1", target: { kind: "wall", wall_id } }) as const;
    expect(check(said, against("w2"), []).problems).toEqual([]);
    expect(check(said, against("w1"), []).problems).not.toEqual([]);
  });

  it("si se corrige de pieza, vale la última", () => {
    const said = "borra el mesón no, la campana";
    expect(check(said, { verb: "delete", id: "e3" }, []).problems).toEqual([]);
    expect(check(said, { verb: "delete", id: "e2" }, []).problems).not.toEqual([]);
    const other = "borra la campana, no el mesón";
    expect(check(other, { verb: "delete", id: "e2" }, []).problems).not.toEqual([]);
  });

  it("«acércala 20 a la campana» es correrla 20, no dejarla a 20", () => {
    const gap = {
      verb: "snap_to",
      id: "e2",
      target: { kind: "piece", id: "e3" },
      gap: 200,
    } as const;
    expect(check("acércala 20 a la campana", gap, ["e2"]).problems).not.toEqual([]);
    expect(check("acércala 20 a la campana", move("right", 200), ["e2"]).problems).toEqual([]);
    for (const said of ["déjala a 20 de la campana", "acércala a 20 de la campana"]) {
      expect(check(said, gap, ["e2"]).problems).toEqual([]);
    }
  });

  it("«5 más» se lee en la única unidad que deja una medida normal", () => {
    const drop = (mm: number) => ({ verb: "resize", id: "s1", dimension: "drop", mm }) as const;
    expect(check("que la cenefa baje 5 más", drop(350), []).problems).toEqual([]);
    expect(check("que la cenefa baje 5 más", drop(5300), []).problems).not.toEqual([]);
  });

  it("dictado sin comas, «60 no 70» puede ser cualquiera de las dos: se pregunta", () => {
    const both = [move("right", 600), move("right", 700)];
    for (const command of both) {
      const { problems, ask } = check("córrela a la derecha unos 60 no 70", command, ["e2"]);
      expect(problems).not.toEqual([]);
      expect(ask?.commands).toEqual(both);
    }
    expect(check("córrela a la derecha 60, no, 70", both[1]!, ["e2"]).problems).toEqual([]);
  });

  it("dos lados para un solo movimiento se preguntan", () => {
    const { ask } = check("córrela 20 a la izquierda no a la derecha", move("left", 200), ["e2"]);
    expect(ask?.commands).toEqual([move("left", 200), move("right", 200)]);
  });
});

describe("borrar algo solo si lo pidió entero", () => {
  const demolish = (id: string) => ({ verb: "set_state", id, state: "demolish" });
  bad([
    ["saca el refrigerador un poco", erase("e1"), []],
    ["saca un poquito el refrigerador", erase("e1"), []],
    ["sácalo un pelo", erase("e1"), ["e1"]],
    ["borra la mitad de la ventana", erase("v1"), []],
    ["bota un pedazo del muro", demolish("w1"), ["w1"]],
    ["bota parte del muro", demolish("w1"), ["w1"]],
  ]);
  good([
    ["saca el refrigerador", erase("e1"), []],
    ["bota el muro", demolish("w1"), ["w1"]],
  ]);
});
