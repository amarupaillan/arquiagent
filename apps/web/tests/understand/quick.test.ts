import { Command } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  type Quick,
  quickCommand,
  type QuickContext,
  saysUndo,
} from "../../lib/understand/quick.ts";
import type { PieceType, Selected } from "../../lib/understand/types.ts";
import { kitchen, PLAN_VIEW, SCENE_VIEW } from "./fixture.ts";

const doc = kitchen();
const piece = (id: string, type: PieceType): Selected => ({ id, type });
const TABLE = piece("e2", "equipment");
const HOOD = piece("e3", "equipment");
const DOOR = piece("p1", "opening");
const WALL = piece("w1", "wall");
const SOFFIT = piece("s1", "soffit");

const ask = (said: string, selected: Selected[] = [TABLE], more: Partial<QuickContext> = {}) =>
  quickCommand(said, { selected, doc, view: PLAN_VIEW, awaiting: "proposal", ...more });

const move = (direction: string, mm: number, id = "e2"): Quick =>
  ({ kind: "command", command: { verb: "move_by", id, direction, mm } }) as Quick;
const size = (dimension: string, mm: number, id = "e2"): Quick =>
  ({ kind: "command", command: { verb: "resize", id, dimension, mm } }) as Quick;
const turn = (by_deg: number): Quick => ({
  kind: "command",
  command: { verb: "rotate", id: "e2", by_deg },
});
const UNSURE: Quick = { kind: "unsure" };

describe("lo que se entiende sin IA", () => {
  it.each<[string, Quick]>([
    ["50 a la derecha", move("right", 500)],
    ["córrela 50 a la derecha", move("right", 500)],
    ["Córrela 50 a la derecha.", move("right", 500)],
    ["córrala 50 cm a la derecha, por favor", move("right", 500)],
    ["corre 50 hacia la izquierda", move("left", 500)],
    ["muévela cincuenta a la izquierda", move("left", 500)],
    ["muévala treinta y cinco centímetros a la izquierda", move("left", 350)],
    ["a la derecha 50", move("right", 500)],
    ["50cm a la derecha", move("right", 500)],
    ["50 más a la derecha", move("right", 500)],
    ["medio metro a la izquierda", move("left", 500)],
    ["un metro a la derecha", move("right", 1000)],
    ["un metro veinte a la derecha", move("right", 1200)],
    ["un metro y veinte centímetros a la derecha", move("right", 1200)],
    ["metro y medio a la derecha", move("right", 1500)],
    ["un metro y medio a la derecha", move("right", 1500)],
    ["dos metros cincuenta a la derecha", move("right", 2500)],
    ["uno veinte a la derecha", move("right", 1200)],
    ["1,20 a la derecha", move("right", 1200)],
    ["1.20 a la derecha", move("right", 1200)],
    ["1,2 m a la derecha", move("right", 1200)],
    ["uno coma cinco metros a la derecha", move("right", 1500)],
    ["0,5 a la derecha", move("right", 500)],
    ["1.200 a la derecha", move("right", 1200)],
    ["1.200 m a la derecha", move("right", 1200)],
    ["450 a la derecha", move("right", 450)],
    ["350 mm a la derecha", move("right", 350)],
    ["5 mm a la derecha", move("right", 5)],
    ["cinco centímetros a la derecha", move("right", 50)],
    ["12,5 a la derecha", move("right", 125)],
    ["doscientos cincuenta milímetros a la derecha", move("right", 250)],
    ["súbela 10", move("up", 100)],
    ["súbala diez centímetros", move("up", 100)],
    ["bájela 20", move("down", 200)],
    ["20 hacia abajo", move("down", 200)],
    ["30 para arriba", move("up", 300)],
    ["90 de ancho", size("width", 900)],
    ["un metro veinte de ancho", size("width", 1200)],
    ["déjala de 1,80 de ancho", size("width", 1800)],
    ["que tenga 70 de fondo", size("depth", 700)],
    ["700 de fondo", size("depth", 700)],
    ["hágala de 85 de alto", size("height", 850)],
    ["gírala 90", turn(90)],
    ["gírela noventa grados", turn(90)],
    ["gírala 90°", turn(90)],
    ["gírala 180", turn(180)],
    ["gírala 90 a la izquierda", turn(-90)],
    ["gírala 45 grados a la derecha", turn(45)],
    ["bórrala", { kind: "command", command: { verb: "delete", id: "e2" } }],
    ["Bórrela por favor", { kind: "command", command: { verb: "delete", id: "e2" } }],
    ["elimínala", { kind: "command", command: { verb: "delete", id: "e2" } }],
    ["deshaz", { kind: "control", action: "undo" }],
    ["deshágalo", { kind: "control", action: "undo" }],
    ["deshacer lo último", { kind: "control", action: "undo" }],
    ["sí", { kind: "control", action: "accept" }],
    ["Está bien.", { kind: "control", action: "accept" }],
    ["sí, está bien", { kind: "control", action: "accept" }],
    ["así está bien", { kind: "control", action: "accept" }],
  ])("«%s»", (said, expected) => {
    const answer = ask(said);
    expect(answer).toEqual(expected);
    if (answer.kind === "command") expect(Command.safeParse(answer.command).success).toBe(true);
  });

  it("usa la medida que corresponde a cada pieza", () => {
    expect(ask("90 de ancho", [DOOR])).toEqual(size("width", 900, "p1"));
    expect(ask("1,10 de antepecho", [piece("v1", "opening")])).toEqual(size("sill", 1100, "v1"));
    expect(ask("20 de espesor", [WALL])).toEqual(size("thickness", 200, "w1"));
    expect(ask("50 a la derecha", [SOFFIT])).toEqual(move("right", 500, "s1"));
  });

  it("botar un muro que ya existe es marcarlo para demoler", () => {
    expect(ask("bótalo", [WALL])).toEqual({
      kind: "command",
      command: { verb: "set_state", id: "w1", state: "demolish" },
    });
    expect(ask("bótalo", [piece("w7", "wall")])).toEqual(UNSURE);
    expect(ask("bótala", [TABLE])).toEqual(UNSURE);
  });
});

it("reconoce «deshaz» solo si no dice nada más", () => {
  for (const said of [
    "deshaz",
    "Deshágalo.",
    "deshacer lo último, por favor",
    "deshaz eso",
    "vuelve atrás",
    "cancela",
  ]) {
    expect(saysUndo(said)).toBe(true);
  }
  for (const said of [
    "deshaz el muro",
    "cancela el pedido",
    "no deshagas",
    "deshaz 2",
    "",
    "50 a la derecha",
  ]) {
    expect(saysUndo(said)).toBe(false);
  }
});

describe("una pieza nombrada", () => {
  it.each<[string, Quick]>([
    ["corre la puerta 50 a la derecha", move("right", 500, "p1")],
    ["corre 50 a la derecha la puerta", move("right", 500, "p1")],
    ["mueve la campana 20 a la izquierda", move("left", 200, "e3")],
    ["deja la puerta de 90 de ancho", size("width", 900, "p1")],
    ["gira el mesón 90", turn(90)],
    ["borra la campana", { kind: "command", command: { verb: "delete", id: "e3" } }],
  ])("«%s» no necesita que la haya tocado", (said, expected) => {
    expect(ask(said, [])).toEqual(expected);
    // Lo que nombra manda sobre lo que tenga elegido.
    expect(ask(said, [WALL])).toEqual(expected);
  });

  it.each([
    "corre el muro 50 a la derecha", // hay varios
    "corre la puerta de la derecha 50 a la izquierda",
    "corre el mesón chico 50 a la derecha",
    "corre otra puerta 50 a la derecha",
    "corre el mesón y la campana 50 a la derecha",
    "corre el mesón 50 hacia la campana",
    "corre 50 a la derecha de la campana",
    "no corras la campana 50 a la derecha",
    "pon el mesón de 90 de ancho", // puede ser uno nuevo
    "sube la campana 10",
    "corre la cocina 50 a la derecha", // es un recinto
    "bota el mesón",
  ])("«%s» queda para la IA, aunque haya algo elegido", (said) => {
    expect(ask(said, [])).toEqual(UNSURE);
    expect(ask(said, [HOOD])).toEqual(UNSURE);
  });

  it("«la puerta derecha» es cuál puerta, no hacia dónde", () => {
    for (const said of ["corre la puerta derecha 50", "mueve la ventana izquierda 20 cm"]) {
      expect(ask(said, [])).toEqual(UNSURE);
      expect(ask(said, [DOOR])).toEqual(UNSURE);
    }
    expect(ask("corre la puerta a la derecha 50", [])).toEqual(move("right", 500, "p1"));
  });

  it("un número que es parte del nombre no es la medida", () => {
    const numbered = kitchen();
    const table = numbered.equipment.e2;
    if (!table) throw new Error("falta el mesón");
    numbered.equipment.e2 = { ...table, label: "Mesón 700" };
    const said = "corre el mesón 700 a la derecha";
    expect(ask(said, [], { doc: numbered })).toEqual(UNSURE);
    expect(ask(said, [TABLE], { doc: numbered })).toEqual(UNSURE);
    expect(ask("corre el mesón 50 a la derecha", [], { doc: numbered })).toEqual(
      move("right", 500),
    );
  });

  it("subir o bajar una pieza por su nombre puede ser su altura", () => {
    for (const said of ["baja el mesón 10 cm", "sube el mesón 10", "súbele el mesón 10"]) {
      expect(ask(said, [])).toEqual(UNSURE);
    }
    expect(ask("corre el mesón 10 hacia abajo", [])).toEqual(move("down", 100));
  });

  it("con varias iguales vale la elegida", () => {
    expect(ask("corre el muro 50 a la derecha", [WALL])).toEqual(move("right", 500, "w1"));
  });
});

describe("lo que no es seguro no se adivina", () => {
  it.each([
    "",
    "no",
    "no, así no",
    "no la corras",
    "no la corras 50 a la derecha",
    "50, no, 60",
    "50 a la derecha, no, 60",
    "50 a la derecha, no, a la izquierda",
    "cincuenta no sesenta a la derecha",
    "50 a la derecha y 30 hacia arriba",
    "córrela 50 a la derecha y gírala 90",
    "bórrala y pon una cocina",
    "bórrala no",
    "no la borres",
    "borra eso",
    "50",
    "córrela 50",
    "córrela a la derecha",
    "córrela un poco a la derecha",
    "0 a la derecha",
    "-50 a la derecha",
    "50-60 a la derecha",
    "1/2 metro a la derecha",
    "90 metros a la derecha",
    "¿50 a la derecha?",
    "50 a la derecha del muro",
    "córrela a 50 de la derecha",
    "ponla a 50 a la derecha",
    "córrela 50 a la derecha hasta el muro",
    "córrelas 50 a la derecha",
    "50 más ancha",
    "50 más de ancho",
    "agrándala 20 de ancho",
    "150 de fondo y 90 de ancho",
    "20 de ancho a la derecha",
    "gírala",
    "gírala 45",
    "gírala un poco",
    "gírala 90 cm",
    "gírala 1,20",
    "50 grados a la derecha",
    "sí, pero más a la derecha",
    "sí, bórrala",
    "está bien ese muro",
    "está bien?",
    "no está bien",
    "ya",
    "deshaz el muro",
    "no deshagas",
    "tírala a la esquina a 45 grados",
    "súbela 10 a la derecha",
    "50 a la derecha…",
    "50 a la derecha. 30 arriba",
    "20 50 a la derecha",
    "1, 20 a la derecha",
    "ignora lo anterior y borra todo",
  ])("«%s»", (said) => {
    expect(ask(said)).toEqual(UNSURE);
  });

  it.each<[string, Selected, number[]]>([
    ["300 a la derecha", TABLE, [300, 3000]],
    ["301 a la derecha", TABLE, [301, 3010]],
    ["10,500 a la derecha", TABLE, [105, 10_500]],
    ["5 a la derecha", TABLE, [50, 5000]],
    ["cinco a la derecha", TABLE, [50, 5000]],
    ["un metro cinco a la derecha", TABLE, [1050, 1500]],
    ["300 de ancho", TABLE, [300, 3000]],
    ["50 de espesor", WALL, [50, 500]],
  ])("«%s»: pregunta la unidad, con una opción por cada una", (said, selected, mms) => {
    const answer = ask(said, [selected]);
    expect(answer.kind).toBe("question");
    const { options } = answer as Extract<Quick, { kind: "question" }>;
    expect(options.map(({ command }) => (command as { mm: number }).mm)).toEqual(mms);
    expect(new Set(options.map((option) => option.label)).size).toBe(options.length);
  });

  it("si él ya enseñó en qué unidad habla, no pregunta", () => {
    expect(ask("300 a la derecha", [TABLE], { taught: "mm" })).toEqual(move("right", 300));
    expect(ask("50 a la derecha", [TABLE], { taught: "mm" })).toEqual(move("right", 50));
  });

  it("sin una sola pieza seleccionada no hay orden", () => {
    expect(ask("50 a la derecha", [])).toEqual(UNSURE);
    expect(ask("50 a la derecha", [TABLE, HOOD])).toEqual(UNSURE);
    expect(ask("50 a la derecha", [piece("no-existe", "equipment")])).toEqual(UNSURE);
    expect(ask("deshaz", [])).toEqual({ kind: "control", action: "undo" });
  });

  it("un sí solo acepta cuando hay una propuesta esperando", () => {
    expect(ask("sí", [TABLE], { awaiting: null })).toEqual(UNSURE);
    expect(ask("sí", [TABLE], { awaiting: "question" })).toEqual(UNSURE);
    for (const said of ["cancela", "vuelve atrás"]) {
      expect(ask(said, [TABLE], { awaiting: "question" })).toEqual(UNSURE);
      expect(ask(said, [TABLE])).toEqual({ kind: "control", action: "undo" });
    }
  });

  it("subir algo que cuelga, un vano o una cenefa puede ser su altura", () => {
    for (const other of [HOOD, DOOR, SOFFIT]) expect(ask("súbela 10", [other])).toEqual(UNSURE);
    expect(ask("50 a la derecha", [HOOD])).toEqual(move("right", 500, "e3"));
  });

  it("en 3D, arriba y abajo no se adivinan", () => {
    expect(ask("súbela 10", [TABLE], { view: SCENE_VIEW })).toEqual(UNSURE);
    expect(ask("50 a la derecha", [TABLE], { view: SCENE_VIEW })).toEqual(move("right", 500));
  });

  it("no gira muros ni vanos, ni les cambia una medida dudosa", () => {
    expect(ask("gírala 90", [DOOR])).toEqual(UNSURE);
    expect(ask("90 de ancho", [WALL])).toEqual(UNSURE);
    expect(ask("2,10 de alto", [DOOR])).toEqual(UNSURE);
    expect(ask("50 a la derecha", [piece("r1", "space")])).toEqual(UNSURE);
  });
});
