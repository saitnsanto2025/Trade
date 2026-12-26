"use client";

import { useCallback, useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export async function registerServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

// The install prompt fires once, often before React mounts, so keep it here.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    listeners.forEach((l) => l());
  });
}

/** Whether the app can be installed here, and how. */
export function useInstall() {
  const [state, setState] = useState(() => ({
    canPrompt: deferredPrompt !== null,
    installed: isStandalone(),
    ios: isIOS(),
  }));
  useEffect(() => {
    const update = () => setState({ canPrompt: deferredPrompt !== null, installed: isStandalone(), ios: isIOS() });
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  const prompt = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    listeners.forEach((l) => l());
    return outcome === "accepted";
  }, []);
  return { ...state, prompt };
}

export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    // iPhone and iPad only allow web push for apps added to the Home Screen.
    return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  return (await currentSubscription()) ? "on" : "off";
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const WANTED = "push-wanted"; // set while notifications are switched on here
const remember = (on: boolean) => {
  try {
    if (on) localStorage.setItem(WANTED, "1");
    else localStorage.removeItem(WANTED);
  } catch {}
};
const wanted = () => {
  try {
    return localStorage.getItem(WANTED) === "1";
  } catch {
    return false;
  }
};

/** Was this subscription made with the server's current key? Without that, every message is refused. */
export function sameKey(used: ArrayBuffer | null | undefined, vapidPublicKey: string) {
  if (!used) return true; // the browser doesn't say
  const a = new Uint8Array(used), b = urlBase64ToUint8Array(vapidPublicKey);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Asks permission and subscribes this device. Returns the subscription keys to save. */
export async function enablePush(vapidPublicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "denied" : "dismissed");
  const keys = await subscribeDevice(vapidPublicKey);
  remember(true);
  return keys;
}

/**
 * Repairs this device's registration when the app opens. Browsers drop
 * subscriptions and the server forgets expired ones, and either would leave
 * alerts silently off. Returns keys to save, or null when nothing is needed.
 */
export async function repairPush(vapidPublicKey: string, known: string[]) {
  if (typeof window === "undefined" || !("Notification" in window) || !("PushManager" in window)) return null;
  if (Notification.permission !== "granted") return null;
  const sub = await currentSubscription();
  if (!sub && !wanted()) return null; // switched off here on purpose
  if (sub && known.includes(sub.endpoint) && sameKey(sub.options?.applicationServerKey, vapidPublicKey)) {
    remember(true);
    return null;
  }
  const keys = await subscribeDevice(vapidPublicKey);
  remember(true);
  return keys;
}

async function subscribeDevice(vapidPublicKey: string) {
  const reg = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready);
  await navigator.serviceWorker.ready;
  let old = await reg.pushManager.getSubscription();
  if (old && !sameKey(old.options?.applicationServerKey, vapidPublicKey)) {
    await old.unsubscribe();
    old = null;
  }
  const sub =
    old ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    }));
  const json = sub.toJSON();
  return {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
    userAgent: navigator.userAgent.slice(0, 200),
  };
}

/** Unsubscribes this device; returns its endpoint so the server copy can be removed. */
export async function disablePush() {
  remember(false);
  const sub = await currentSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}
