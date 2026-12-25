import { FILES_MAX, type Picked } from "../../lib/library/intake/unpack";

/** Lo que se soltó en la página, entrando en las carpetas. */
export async function pickedFrom(data: DataTransfer): Promise<Picked[]> {
  // Hay que pedirlo todo antes de esperar nada: después el navegador vacía la lista.
  const items = [...data.items].map((item) => ({
    entry: item.webkitGetAsEntry(),
    file: item.getAsFile(),
  }));
  const picked: Picked[] = [];
  for (const { entry, file } of items) {
    if (entry) await walk(entry, "", picked);
    else if (file) picked.push({ path: file.name, file });
  }
  return picked;
}

async function walk(entry: FileSystemEntry, folder: string, picked: Picked[]): Promise<void> {
  if (picked.length > FILES_MAX) return;
  const path = `${folder}${entry.name}`;
  if (entry instanceof FileSystemFileEntry) {
    const file = await new Promise<File | null>((resolve) =>
      entry.file(resolve, () => resolve(null)),
    );
    if (file) picked.push({ path, file });
  } else if (entry instanceof FileSystemDirectoryEntry) {
    const reader = entry.createReader();
    // Entrega de a cien: se pide hasta que no quede nada.
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((resolve) =>
        reader.readEntries(resolve, () => resolve([])),
      );
      if (some.length === 0) return;
      for (const next of some) await walk(next, `${path}/`, picked);
    }
  }
}
