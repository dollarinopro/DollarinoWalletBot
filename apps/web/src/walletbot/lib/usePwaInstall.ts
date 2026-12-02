import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

let deferredInstallEvent: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallEvent = e as BeforeInstallPromptEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallEvent = null;
    listeners.forEach((fn) => fn());
  });
}

export function usePwaInstall() {
  const [canPrompt, setCanPrompt] = useState<boolean>(() => Boolean(deferredInstallEvent));
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  });
  const [isIos] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return /iphone|ipad|ipod/i.test(navigator.userAgent);
  });

  useEffect(() => {
    const sync = () => {
      setCanPrompt(Boolean(deferredInstallEvent));
      if (
        window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
      ) {
        setIsInstalled(true);
      }
    };
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual_ios' | 'unavailable'> => {
    if (deferredInstallEvent) {
      await deferredInstallEvent.prompt();
      const choice = await deferredInstallEvent.userChoice;
      if (choice.outcome === 'accepted') {
        deferredInstallEvent = null;
        setCanPrompt(false);
        setIsInstalled(true);
      }
      return choice.outcome;
    }
    if (isIos) return 'manual_ios';
    return 'unavailable';
  }, [isIos]);

  return { canPrompt, isInstalled, isIos, promptInstall };
}
