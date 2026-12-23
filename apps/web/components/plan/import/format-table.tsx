import { AS_PHOTO, type Format, MEASURED, NOT_READ } from "../../../lib/imports/formats";

const GROUPS: ReadonlyArray<readonly [string, readonly Format[]]> = [
  ["Entran con sus medidas", MEASURED],
  ["Los lee la IA, como un croquis", AS_PHOTO],
  ["No puedo leerlos: cómo exportarlos", NOT_READ],
];

/** Qué archivos sirven, para el que tenga la duda. */
export function FormatTable() {
  return (
    <details>
      <summary className="flex min-h-12 cursor-pointer items-center font-medium underline underline-offset-4">
        ¿Qué archivos puedo subir?
      </summary>
      <table className="w-full text-left text-[0.9375rem]">
        {GROUPS.map(([title, formats]) => (
          <tbody key={title}>
            <tr>
              <th colSpan={2} scope="colgroup" className="pt-3 pb-1 font-semibold">
                {title}
              </th>
            </tr>
            {formats.map(({ name, how }) => (
              <tr key={name} className="border-line border-t align-top">
                <th scope="row" className="w-2/5 py-2 pr-3 font-medium">
                  {name}
                </th>
                <td className="text-ink-soft py-2">{how}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </details>
  );
}
