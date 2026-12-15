// BOSS service worker (split-payload round, 2026-12-13).
// Cache name is keyed to the build version embedded in the shell
// manifest, so a new library build installs a new worker, cleans
// the old caches on activate, and never serves stale payloads.
// Payload files under data/ are content-hashed and immutable:
// cache-first. The shell is cache-first with background
// revalidation, so the library opens offline at once and an
// updated shell is picked up for the next load.
const CACHE = 'boss-44620a608c6cb7f6';
const SHELL = ['./', './index.html'];
self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return fetch(u).then(function (r) {
          if (r.ok) return c.put(u, r);
        }).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});
self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('boss-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});
self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/data/') >= 0) {
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match(req, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (resp) {
            if (resp.ok) c.put(req, resp.clone());
            return resp;
          });
        });
      })
    );
    return;
  }
  if (req.mode === 'navigate' || url.pathname.endsWith('/') ||
      url.pathname.endsWith('/index.html')) {
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match('./index.html').then(function (hit) {
          const net = fetch(req).then(function (resp) {
            if (resp.ok) c.put('./index.html', resp.clone());
            return resp;
          }).catch(function () { return null; });
          if (hit) { e.waitUntil(net); return hit; }
          return net.then(function (resp) {
            if (resp) return resp;
            throw new Error('offline and no cached shell');
          });
        });
      })
    );
  }
});
