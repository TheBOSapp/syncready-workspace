/// <reference types="vite-plugin-pwa/client" />
// The only place that registers the app's service worker. Never registers in dev or Lovable previews.

const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const PREVIEW_HOST = "id-preview--73cb2569-d040-4056-86e9-86acb1996ac8.lovable.app";

function isRefused(): boolean {
  if (!import.meta.env.PROD) return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  const h = window.location.hostname.toLowerCase();
  const label = h.split(".")[0] ?? "";
  const lovableish = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"].some((d) => h.endsWith(d));
  if (lovableish && PREVIEW_LABEL.test(label)) return true;
  if (h === PREVIEW_HOST) return true;
  if (/^project--[a-z0-9-]+-dev\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(h)) return true;
  for (const d of ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"]) {
    if (h === d || h.endsWith("." + d)) return true;
  }
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

async function unregisterOld() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    regs
      .filter((r) => (r.active ?? r.waiting ?? r.installing)?.scriptURL.endsWith("/sw.js"))
      .map((r) => r.unregister()),
  );
}

export async function setupPwa(onNeedRefresh: (apply: () => void) => void) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (isRefused()) {
    await unregisterOld().catch(() => {});
    return;
  }
  const { registerSW } = await import("virtual:pwa-register");
  const updateSW = registerSW({
    onNeedRefresh() {
      onNeedRefresh(() => void updateSW(true));
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      // Check for a new version every 30 minutes and whenever the app comes back online.
      setInterval(() => void registration.update().catch(() => {}), 30 * 60 * 1000);
      window.addEventListener("online", () => void registration.update().catch(() => {}));
      void (async () => {
        try {
          const cache = await caches.open(`workbox-runtime-${registration.scope}`);
          if (!(await cache.match(location.pathname))) await cache.add(location.pathname);
        } catch {
          /* ignore */
        }
      })();
    },
  });
}
