import localFont from "next/font/local";

/** Geist (licencia OFL, ver OFL-Geist.txt). La usan el menú y la mesa. */
export const geist = localFont({
  src: "./Geist-Variable.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
});
