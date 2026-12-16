/* Auto-generated Offline Service Worker for Quartz v4 (build d7c30c1dee) */
const CACHE_NAME = "notes-offline-v1";
const CACHE_PREFIX = "notes-offline-";
const BASE_PATH = "/study-notes/";
const TRUSTED_CDN_HOSTS = new Set(["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com"]);
const STATIC_ASSET_RE = /\.(?:css|js|mjs|png|jpe?g|gif|webp|svg|ico|bmp|avif|woff2?|ttf|otf|pdf|mp3|mp4|webm)$/i;
const MATCH_OPTS = { ignoreSearch: true, ignoreVary: true };

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function sanitizeForCache(res) {
  if (!res || res.type === "opaque") return res;
  if (!res.redirected && !res.headers.has("vary")) return res;
  try {
    const headers = new Headers(res.headers);
    headers.delete("vary");
    const body = await res.clone().arrayBuffer();
    return new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  } catch {
    return res;
  }
}

async function putClean(requestOrUrl, res) {
  if (!res || (!res.ok && res.type !== "opaque")) return;
  try {
    const clean = await sanitizeForCache(res);
    const cache = await caches.open(CACHE_NAME);
    await cache.put(requestOrUrl, clean);
  } catch {
    // ignore storage quota errors on passive background puts
  }
}

function buildPathCandidates(pathname) {
  const rawSet = new Set([pathname]);
  if (pathname.includes("+")) rawSet.add(pathname.replace(/\+/g, "%2B"));
  if (/%2B/i.test(pathname)) rawSet.add(pathname.replace(/%2B/gi, "+"));

  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  };

  for (const p of rawSet) {
    add(p);
    if (p.endsWith("/")) {
      add(p + "index.html");
      if (p.length > 1) {
        add(p.slice(0, -1));
        add(p.slice(0, -1) + ".html");
      }
    } else if (p.endsWith(".html")) {
      const noExt = p.slice(0, -5);
      add(noExt);
      if (noExt.endsWith("/index")) {
        add(noExt.slice(0, -5));
      } else {
        add(noExt + "/");
      }
    } else {
      add(p + ".html");
      add(p + "/");
      add(p + "/index.html");
    }
  }
  return out;
}

async function matchFromCache(request) {
  // Search across all caches (preferring CACHE_NAME) with ignoreSearch & ignoreVary
  const cache = await caches.open(CACHE_NAME);
  const direct = await cache.match(request, MATCH_OPTS);
  if (direct) return direct;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return caches.match(request, MATCH_OPTS);
  }

  const candidates = buildPathCandidates(url.pathname);
  for (const cand of candidates) {
    const fullUrl = new URL(cand, url.origin).href;
    const hit = await cache.match(fullUrl, MATCH_OPTS);
    if (hit) return hit;
  }

  for (const cand of candidates) {
    const fullUrl = new URL(cand, url.origin).href;
    const hit = await caches.match(fullUrl, MATCH_OPTS);
    if (hit) return hit;
  }

  return undefined;
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isTrustedCdn = TRUSTED_CDN_HOSTS.has(url.hostname);

  if (!isSameOrigin && !isTrustedCdn) return;

  // Always prefer fresh network for the offline manifest itself
  if (isSameOrigin && url.pathname.endsWith("/offline-assets.json")) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) putClean(request, res.clone());
          return res;
        })
        .catch(() => matchFromCache(request)),
    );
    return;
  }

  const isStaticAsset = !isSameOrigin || STATIC_ASSET_RE.test(url.pathname);

  if (!isStaticAsset) {
    // HTML pages & contentIndex.json:
    // If browser already knows it's offline, serve from cache immediately in 0ms;
    // otherwise try network with short 1.8s timeout and fall back to cache.
    event.respondWith(
      (async () => {
        if (self.navigator && self.navigator.onLine === false) {
          const cached = await matchFromCache(request);
          if (cached) return cached;
        }

        try {
          const netRes = await fetchWithTimeout(request, 1800);
          if (netRes && netRes.ok) {
            putClean(request, netRes.clone());
            return netRes;
          }
          const cached = await matchFromCache(request);
          if (cached) return cached;
          return netRes;
        } catch {
          const cached = await matchFromCache(request);
          if (cached) return cached;
          return new Response(
            "当前处于离线状态且该页面尚未缓存：" + decodeURIComponent(url.pathname) + "\n请联网后点击右下角「离线缓存」。",
            {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            },
          );
        }
      })(),
    );
    return;
  }

  // Static assets (CSS, JS, images, fonts, KaTeX/Mermaid CDN): Cache-first
  event.respondWith(
    (async () => {
      const cached = await matchFromCache(request);
      if (cached) return cached;
      try {
        const netRes = await fetch(request);
        if (netRes && (netRes.ok || netRes.type === "opaque")) {
          putClean(request, netRes.clone());
        }
        return netRes;
      } catch {
        return new Response("", { status: 504 });
      }
    })(),
  );
});
