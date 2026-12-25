/** Listados de equipos inventados, fotografiados: para medir la copia de códigos. */
export interface Sheet {
  id: string;
  held: boolean;
  /** Columnas, en el orden del papel. */
  heads: string[];
  /** Un texto solo es un título de zona. */
  rows: (string[] | string)[];
  /** Lo que hay que copiar. Lo que no está aquí hay que saltarlo. */
  truth: Record<string, string>;
  /** Filas tapadas por una mancha. */
  smudged?: number[];
  turn: number;
}

export const SHEETS: Sheet[] = [
  {
    id: "marca-antes",
    held: false,
    heads: ["ITEM", "MARCA", "CANT.", "DESCRIPCIÓN", "MEDIDAS"],
    rows: [
      "ZONA K · COCINA CALIENTE",
      ["K1", "Marca A", "1", "Horno mixto 10 bandejas", "85x78"],
      ["K2", "Marca B", "2", "Freidora doble cuba", "80x90"],
      ["K3", "Marca A", "1", "Marmita volcable 100 lts", "120x90"],
      ["K5", "Marca C", "1", "Plancha lisa", "80x90"],
      ["K6", "", "1", "Mesón de apoyo", "80x90"],
      "ZONA B · LAVADO",
      ["B1", "Marca D", "1", "Lavavajillas de capota", "70x75"],
      ["B2", "", "2", "Mesón entrada con ducha", "150x70"],
      ["B8", "", "1", "Estantería escurridora", "120x50"],
    ],
    truth: {
      K1: "Horno mixto 10 bandejas",
      K2: "Freidora doble cuba",
      K3: "Marmita volcable 100 lts",
      K5: "Plancha lisa",
      K6: "Mesón de apoyo",
      B1: "Lavavajillas de capota",
      B2: "Mesón entrada con ducha",
      B8: "Estantería escurridora",
    },
    turn: -2,
  },
  {
    id: "manchado",
    held: false,
    heads: ["Nº", "EQUIPO", "CANT."],
    rows: [
      ["M1", "Mesón refrigerado 3 puertas", "1"],
      ["M2", "Cortadora de fiambre", "1"],
      ["M3", "Lavafondos 2 tazas", "2"],
      ["M4", "Batidora planetaria 20 lts", "1"],
      ["M5a", "Repisa mural doble", "4"],
      ["M5b", "Repisa mural simple", "2"],
      ["M7", "Balanza de mesón", "1"],
      ["M8", "Carro porta bandejas", "3"],
    ],
    truth: {
      M1: "Mesón refrigerado 3 puertas",
      M3: "Lavafondos 2 tazas",
      M4: "Batidora planetaria 20 lts",
      M5a: "Repisa mural doble",
      M5b: "Repisa mural simple",
      M8: "Carro porta bandejas",
    },
    smudged: [1, 6],
    turn: 3,
  },
  {
    id: "dos-renglones",
    held: true,
    heads: ["EQUIPO", "MODELO", "CÓD.", "KW"],
    rows: [
      ["Abatidor de temperatura<br>5 bandejas", "X-105", "R1", "1,4"],
      ["Refrigerador vertical<br>2 puertas", "X-220", "R2", "0,6"],
      ["Congelador vertical", "X-221", "R3", "0,9"],
      ["Fabricadora de hielo<br>con depósito", "H-40", "R4", "0,5"],
      ["Filtro de agua", "", "R10", ""],
      ["Vitrina refrigerada<br>de autoservicio", "V-15", "R11", "0,8"],
    ],
    truth: {
      R1: "Abatidor de temperatura 5 bandejas",
      R2: "Refrigerador vertical 2 puertas",
      R3: "Congelador vertical",
      R4: "Fabricadora de hielo con depósito",
      R10: "Filtro de agua",
      R11: "Vitrina refrigerada de autoservicio",
    },
    turn: -4,
  },
];

/** La hoja impresa, tomada con un teléfono: inclinada, con sombra y algo borrosa. */
export function sheetPage({ heads, rows, smudged = [], turn }: Sheet): string {
  const body = rows
    .map((row, index) =>
      typeof row === "string"
        ? `<tr><th colspan="${heads.length}">${row}</th></tr>`
        : `<tr class="${smudged.includes(index) ? "smudged" : ""}">${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`,
    )
    .join("");
  return `<!doctype html><style>
body{margin:0;background:#5b4a3a;display:grid;place-items:center;height:100vh}
main{background:#f7f5ee;padding:46px 40px;width:1000px;transform:rotate(${turn}deg);filter:blur(.7px) contrast(.88);box-shadow:0 18px 40px #0008}
table{border-collapse:collapse;width:100%;font:22px Arial}td,th{border:1px solid #777;padding:9px 12px;text-align:left}
.smudged td{filter:blur(9px)}main:after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,#0000 55%,#0004)}
</style><main><table><tr>${heads.map((head) => `<th>${head}</th>`).join("")}</tr>${body}</table></main>`;
}
