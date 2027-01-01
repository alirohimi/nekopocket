import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { getInstallPlatform, type InstallPlatform } from '../lib/pwaInstall';

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome?: 'accepted' | 'dismissed' } | void>;
}
type InstallNavigator = Navigator & { standalone?: boolean; install?: () => Promise<unknown> };
interface InstallController { platform: InstallPlatform; install: () => Promise<boolean>; busy: boolean }
const InstallContext = createContext<InstallController | null>(null);

function readPlatform(prompt: InstallPrompt | null): InstallPlatform {
  if (typeof window === 'undefined') return 'hidden';
  const nav = window.navigator as InstallNavigator;
  return getInstallPlatform({
    userAgent: nav.userAgent, platform: nav.platform, maxTouchPoints: nav.maxTouchPoints,
    standalone: nav.standalone === true,
    displayModeStandalone: window.matchMedia?.('(display-mode: standalone)').matches ?? false,
    hasNativePrompt: !!prompt, hasInstallMethod: typeof nav.install === 'function',
  });
}

/** Keep the browser's one-shot prompt above the app's auth and route switches. */
export function InstallAppProvider({ children }: { children: ReactNode }) {
  const prompt = useRef<InstallPrompt | null>(null);
  const installed = useRef(false);
  const inFlight = useRef(false);
  const [platform, setPlatform] = useState<InstallPlatform>(() => readPlatform(null));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = () => setPlatform(installed.current ? 'hidden' : readPlatform(prompt.current));
    const onPrompt = (event: Event) => {
      if (typeof (event as InstallPrompt).prompt !== 'function') return;
      event.preventDefault();
      prompt.current = event as InstallPrompt;
      update();
    };
    const onInstalled = () => { installed.current = true; prompt.current = null; update(); };
    const media = window.matchMedia?.('(display-mode: standalone)');
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    media?.addEventListener?.('change', update);
    update();
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      media?.removeEventListener?.('change', update);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (inFlight.current || installed.current || platform === 'hidden') return false;
    const event = prompt.current;
    const nav = window.navigator as InstallNavigator;
    if (!event && typeof nav.install !== 'function') return false;
    inFlight.current = true;
    setBusy(true);
    // Browser prompts require a user gesture and are single-use; never replay.
    prompt.current = null;
    try {
      const outcome = event ? await event.prompt() : await nav.install?.();
      if (outcome && typeof outcome === 'object' && 'outcome' in outcome && outcome.outcome === 'accepted') {
        installed.current = true;
      }
      return true; // Browser handled the click; no false installation success message.
    } catch {
      return false;
    } finally {
      setPlatform(installed.current ? 'hidden' : readPlatform(prompt.current));
      inFlight.current = false;
      setBusy(false);
    }
  };
  return <InstallContext.Provider value={{ platform, install, busy }}>{children}</InstallContext.Provider>;
}

export function InstallApp() {
  const controller = useContext(InstallContext);
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!controller || controller.platform === 'hidden') return null;
  const ios = controller.platform === 'ios';
  const start = async () => {
    if (controller.platform === 'native') {
      if (!(await controller.install())) setOpen(true);
    } else {
      setOpen((value) => !value);
    }
  };
  return (
    <section className="install-app" aria-label="Install NekoPocket">
      <button type="button" className="btn ghost install-app-button" onClick={() => void start()}
        aria-expanded={open} aria-controls={id} disabled={controller.busy}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 6v9m-3-3 3 3 3-3M10 19h4"/>
        </svg>
        <span>Install NekoPocket</span>
      </button>
      {open && <div id={id} className="install-app-guide">
        <strong>{ios ? 'Add NekoPocket to your iPhone or iPad' : 'Install on your device'}</strong>
        {ios ? <ol>
          <li>Open this page in Safari. Tap <strong>Share</strong> (square with an upward arrow); if needed, open the page menu first.</li>
          <li>Choose <strong>Add to Home Screen</strong>. Scroll or edit actions if you don't see it.</li>
          <li>Enable <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
        </ol> : <p>Look for the install icon in your browser's address bar or its menu (Install app / Add to Home Screen). If unavailable, open NekoPocket in a compatible browser.</p>}
        <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Got it</button>
      </div>}
    </section>
  );
}
