import { Check, Download, MonitorSmartphone, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { isStandaloneApp, registerPwa } from "@/lib/pwa";
import { Modal } from "./ui";

/** Chrome/Edge/Android install prompt event (not in the standard TS lib). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Platform = "ios" | "android" | "edge" | "chrome" | "other";

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  if (/android/i.test(ua)) return "android";
  if (/edg\//i.test(ua)) return "edge";
  if (/chrome|chromium|crios/i.test(ua)) return "chrome";
  return "other";
}

const STEPS: Record<Platform, { title: string; steps: string[] }> = {
  chrome: {
    title: "Install on this computer (Chrome)",
    steps: [
      "Click the install icon at the right end of the address bar, if you see it.",
      "Or open the ⋮ menu (top right) → Save and share → Install page as app…",
      "Click Install. AgriLedger opens in its own window, with a desktop icon.",
    ],
  },
  edge: {
    title: "Install on this computer (Edge)",
    steps: [
      "Click the install icon at the right end of the address bar, if you see it.",
      "Or open the … menu (top right) → Apps → Install this site as an app.",
      "Click Install. AgriLedger opens in its own window, with a desktop icon.",
    ],
  },
  android: {
    title: "Install on this phone (Android)",
    steps: [
      "Open the ⋮ menu in Chrome (top right).",
      "Tap Install app, or Add to Home screen.",
      "Tap Install. AgriLedger appears on your home screen like a normal app.",
    ],
  },
  ios: {
    title: "Install on this iPhone / iPad",
    steps: [
      "Tap the Share button in Safari (square with an arrow).",
      "Scroll down and tap Add to Home Screen.",
      "Tap Add. AgriLedger appears on your home screen like a normal app.",
    ],
  },
  other: {
    title: "Install AgriLedger",
    steps: [
      "Open this page in Chrome or Edge on the computer, or Chrome on an Android phone.",
      "Use the browser menu: Install app / Install page as app / Add to Home screen.",
      "AgriLedger then opens in its own window, like a normal app.",
    ],
  },
};

/**
 * "Install App" card in the sidebar foot.
 * - When the browser offers an install prompt, one click installs.
 * - Otherwise it opens simple steps for this device/browser.
 * - Hidden once already running as the installed app (shows a small
 *   "App installed" note instead, so staff know it worked).
 */
export function InstallApp() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("other");

  useEffect(() => {
    registerPwa();
    setPlatform(detectPlatform());
    setInstalled(isStandaloneApp());

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
      setHelpOpen(false);
    };
    const media = window.matchMedia("(display-mode: standalone)");
    const onDisplay = () => setInstalled(isStandaloneApp());

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener?.("change", onDisplay);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener?.("change", onDisplay);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) {
      setHelpOpen(true);
      return;
    }
    const promptEvent = deferred;
    setDeferred(null);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      setHelpOpen(true);
    }
  }, [deferred]);

  if (installed) {
    return (
      <div className="ag-install-card ag-install-done" title="AgriLedger is installed on this device">
        <span className="ag-install-icon"><Check size={17} /></span>
        <span className="ag-two ag-grow"><b>App installed</b><small>Running as an app</small></span>
      </div>
    );
  }

  const guide = STEPS[platform];
  return (
    <>
      <button
        type="button"
        className="ag-install-card"
        aria-label="Install AgriLedger app on this device"
        title="Install AgriLedger app on this device"
        onClick={install}
      >
        <span className="ag-install-icon"><Download size={17} /></span>
        <span className="ag-two ag-grow">
          <b>Install App</b>
          <small>{deferred ? "One click — PC & phone" : "PC & phone app"}</small>
        </span>
        <MonitorSmartphone size={16} className="ag-install-side" />
      </button>

      {helpOpen && (
        <Modal
          title="Install AgriLedger ERP"
          onClose={() => setHelpOpen(false)}
          footer={
            <>
              <button type="button" className="ag-btn ag-btn-soft" onClick={() => setHelpOpen(false)}>
                <X size={15} /> Close
              </button>
              {deferred && (
                <button type="button" className="ag-btn ag-btn-primary" onClick={install}>
                  <Download size={15} /> Install now
                </button>
              )}
            </>
          }
        >
          <p className="ag-install-lead">
            Install AgriLedger on this device and it opens in its own window —
            desktop icon on the computer, home-screen icon on the phone. Same
            shop, same data.
          </p>
          <h3 className="ag-install-guide-title">{guide.title}</h3>
          <ol className="ag-install-steps">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="ag-install-note">
            If the browser shows an <b>Install</b> button in the address bar,
            that works too.
          </p>
        </Modal>
      )}
    </>
  );
}
