"use client";

import { useEffect, useState } from "react";

import { Line, Sheet } from "@/components/ui/r58";
import { installMode, type InstallMode } from "@/lib/pwa/install";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type InstallWindow = Window & { __tkInstall?: PromptEvent | null; __tkInstalled?: boolean };

const COPY = {
  en: {
    install: "Install Traike on your phone",
    close: "Close",
    ios: "In Safari, tap the Share button, then “Add to Home Screen”. Traike opens from its icon, like any app.",
    manual: "Open the browser menu (⋮) and choose “Install app” or “Add to Home screen”. It works best in Chrome.",
  },
  he: {
    install: "התקנת Traike בטלפון",
    close: "סגירה",
    ios: "בספארי: לחצו על כפתור השיתוף, ואז על ״הוספה למסך הבית״. Traike ייפתח מהאייקון שלו, כמו כל אפליקציה.",
    manual: "פתחו את תפריט הדפדפן (⋮) ובחרו ״התקנת אפליקציה״ או ״הוספה למסך הבית״. ב‑Chrome זה עובד הכי טוב.",
  },
};

function read(): InstallMode {
  const w = window as InstallWindow;
  const nav = navigator as Navigator & { standalone?: boolean };
  return installMode({
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true || nav.standalone === true,
    installed: w.__tkInstalled === true,
    hasPrompt: Boolean(w.__tkInstall),
    ios: /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1),
  });
}

/** One row ("Install Traike on your phone"); hidden once Traike runs as an installed app. */
export function InstallApp({ lang }: { lang: "en" | "he" }) {
  const t = COPY[lang];
  // Hidden until the browser has been read, so the server and first client render agree.
  const [mode, setMode] = useState<InstallMode>("installed");
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const sync = () => setMode(read());
    sync();
    window.addEventListener("tk-install", sync);
    return () => window.removeEventListener("tk-install", sync);
  }, []);
  if (mode === "installed") return null;

  const onClick = async () => {
    const w = window as InstallWindow;
    const prompt = w.__tkInstall;
    if (!prompt) {
      setHelp(true);
      return;
    }
    w.__tkInstall = null; // the browser's dialog opens once per event
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") w.__tkInstalled = true;
    setMode(read());
  };

  return (
    <>
      <Line icon="install" label={t.install} onClick={() => void onClick()} testId="install-app" />
      <Sheet open={help} onClose={() => setHelp(false)} title={t.install} closeLabel={t.close} dir={lang === "he" ? "rtl" : "ltr"} testId="install-help">
        <p className="bodyText">{mode === "ios" ? t.ios : t.manual}</p>
      </Sheet>
    </>
  );
}
