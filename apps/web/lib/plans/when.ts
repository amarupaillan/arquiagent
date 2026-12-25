// Fechas y saludo en hora de Chile, sin importar dónde corre el servidor. Sin "server-only": se prueba.
const timeZone = "America/Santiago";
const dayFormat = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone });
const timeFormat = new Intl.DateTimeFormat("es-CL", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone,
});
const longFormat = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone,
});
const hourFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone,
});
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone });

/** "hoy, 14:05", "ayer, 09:30" o "11 dic., 23:10". */
export function when(iso: string, now: Date): string {
  const date = new Date(iso);
  const day = dayKey.format(date);
  const yesterday = new Date(now.getTime() - 86_400_000);
  const label =
    day === dayKey.format(now)
      ? "hoy"
      : day === dayKey.format(yesterday)
        ? "ayer"
        : dayFormat.format(date);
  return `${label}, ${timeFormat.format(date)}`;
}

export function greeting(now: Date): string {
  const hour = Number(hourFormat.format(now));
  if (hour >= 6 && hour < 12) return "Buenos días";
  return hour >= 12 && hour < 20 ? "Buenas tardes" : "Buenas noches";
}

/** "Martes, 22 de diciembre". */
export function longDay(now: Date): string {
  const text = longFormat.format(now);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
