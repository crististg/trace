import localFont from "next/font/local";
import { Montserrat } from "next/font/google";

export const michroma = localFont({
  src: "./fonts/Michroma-Regular.ttf",
  variable: "--font-michroma",
  display: "swap",
});

export const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-montserrat",
  display: "swap",
});
