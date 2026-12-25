import localFont from "next/font/local";

/** IBM Plex Sans (licencia OFL, ver OFL-IBMPlexSans.txt): toda la interfaz y los números del plano. */
export const plex = localFont({
  src: "./IBMPlexSans-Variable.woff2",
  weight: "100 700",
  variable: "--font-plex",
  display: "swap",
});

/** Jaro (licencia OFL, ver OFL-Jaro.txt): solo títulos. Es la letra abierta más parecida a la del logo. */
export const jaro = localFont({
  src: "./Jaro-Variable.woff2",
  weight: "400",
  variable: "--font-jaro",
  display: "swap",
});
