import type { Metadata, Viewport } from "next";
import { Alef, Assistant, Fraunces, Frank_Ruhl_Libre, Heebo, Jost, Karantina, Manrope, Open_Sans, Playpen_Sans_Hebrew, Rubik, Secular_One } from "next/font/google";
import { ThemeSync } from "@/components/theme/ThemeSync";
import { INSTALL_INIT_SCRIPT } from "@/lib/pwa/install";
import { THEME_INIT_SCRIPT } from "@/lib/theme/theme";
import "./globals.css";
import "./r58.css";

const SPLASH_INIT_SCRIPT = `(function(){try{if(sessionStorage.getItem("traike.splashSeen"))document.documentElement.setAttribute("data-splash-seen","")}catch(e){document.documentElement.setAttribute("data-splash-seen","")}})()`;

const heebo = Heebo({
  subsets: ["hebrew", "latin"],
  variable: "--font-heebo",
  display: "swap",
});

const secular = Secular_One({
  weight: "400",
  subsets: ["hebrew", "latin"],
  variable: "--font-secular",
  display: "swap",
});

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap" });
const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });
// Round 13 Hebrew pairing: Assistant under Manrope, Frank Ruhl Libre under Fraunces.
const assistant = Assistant({ subsets: ["hebrew", "latin"], variable: "--font-assistant", display: "swap" });
const frank = Frank_Ruhl_Libre({ subsets: ["hebrew", "latin"], variable: "--font-frank", display: "swap" });

// Round 22: the one display voice (Karantina), the Home tile names (Rubik Black) and the Plan category labels (Playpen Sans Hebrew).
const karantina = Karantina({ weight: "700", subsets: ["hebrew", "latin"], variable: "--font-karantina", display: "swap" });
const rubik = Rubik({ weight: "900", subsets: ["hebrew", "latin"], variable: "--font-rubik", display: "swap" });
const playpen = Playpen_Sans_Hebrew({ weight: "700", subsets: ["hebrew", "latin"], variable: "--font-playpen", display: "swap", adjustFontFallback: false });

// Round 33 look: Jost for numbers, the TRAIKE word mark and English banner captions; Alef 700 for Hebrew banner captions.
const jost = Jost({ weight: ["400", "500", "600"], subsets: ["latin"], variable: "--font-jost", display: "swap" });
const alef = Alef({ weight: "700", subsets: ["hebrew", "latin"], variable: "--font-alef", display: "swap" });

// Round 34 look: Open Sans is the UI font everywhere (Hebrew + Latin); Heebo stays for the Home greeting and section titles, Jost 500 for the word mark.
const openSans = Open_Sans({ weight: ["400", "500", "600", "700"], subsets: ["hebrew", "latin"], variable: "--font-opensans", display: "swap" });

export const metadata: Metadata = {
  title: "Traike — Your Personal Hiking Companion",
  description:
    "Tell Traike how much time you have. It builds a walk around your pace, your interests, and the city in front of you — and adapts as you go.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the walk HUD pad for the notch / home bar via env(safe-area-inset-*),
  // and stops Samsung's forced dark mode from repainting the cream UI.
  viewportFit: "cover",
  colorScheme: "only light",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F6F1" },
    { media: "(prefers-color-scheme: dark)", color: "#0B191C" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Before first paint: this session has already seen the opening (or sessionStorage is blocked), so the splash is hidden by CSS. */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_INIT_SCRIPT }} />
        {/* Before React: keep the browser's one install offer for the "Install Traike" button. */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_INIT_SCRIPT }} />
      </head>
      <body
        className={`${heebo.variable} ${secular.variable} ${fraunces.variable} ${manrope.variable} ${assistant.variable} ${frank.variable} ${karantina.variable} ${rubik.variable} ${playpen.variable} ${jost.variable} ${alef.variable} ${openSans.variable} antialiased`}
      >
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
