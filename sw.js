// BOSS service worker (split-payload round, 2026-12-13).
// Cache name is keyed to the build version embedded in the shell
// manifest, so a new library build installs a new worker, cleans
// the old caches on activate, and never serves stale payloads.
// Payload files under data/ are content-hashed and immutable:
// cache-first. The shell is cache-first with background
// revalidation, so the library opens offline at once and an
// updated shell is picked up for the next load.
const CACHE = 'boss-4e4d78e8211ac878';
const SHELL = ['./', './index.html'];
self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        // Tranche 4 QA O3: a failed shell fetch fails the install,
        // so the old worker and its cached shell stay in place
        // instead of activate deleting the only offline shell.
        return fetch(u).then(function (r) {
          if (!r.ok) throw new Error('shell fetch failed: ' + u);
          return c.put(u, r);
        });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});
self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      var old = keys.filter(function (k) {
        return k.indexOf('boss-') === 0 && k !== CACHE;
      });
      // QA (2026-12-16): payload files under data/ are content-hashed
      // and immutable, and the student may have downloaded the whole
      // library for offline use. Deleting the old cache outright
      // threw that download away on every update. Migrate the data
      // entries into the new cache first, then delete the old.
      return caches.open(CACHE).then(function (dest) {
        return Promise.all(old.map(function (k) {
          return caches.open(k).then(function (src) {
            return src.keys().then(function (reqs) {
              return Promise.all(reqs.filter(function (r) {
                return new URL(r.url).pathname.indexOf('/data/') >= 0;
              }).map(function (r) {
                return src.match(r).then(function (resp) {
                  if (resp) return dest.put(r, resp);
                }).catch(function () {});
              }));
            });
          }).catch(function () {});
        }));
      }).then(function () {
        return caches.open(CACHE).then(function (dest) {
          return dest.match('./index.html').then(function (have) {
            if (have) return true;
            // New cache lacks the shell: carry the old one over
            // before any deletion, so offline open survives.
            return Promise.all(old.map(function (k) {
              return caches.open(k).then(function (src) {
                return src.match('./index.html').then(function (resp) {
                  if (resp) return dest.put('./index.html', resp);
                });
              }).catch(function () {});
            })).then(function () {
              return dest.match('./index.html').then(function (h) { return !!h; });
            });
          });
        }).then(function (shellSafe) {
          if (!shellSafe) return; // keep old caches; they hold the shell
          return Promise.all(old.map(function (k) { return caches.delete(k); }));
        });
      });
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
          // Tranche 4 QA O1: do not cache here. This response is
          // unverified; caching it poisoned the cache-first path
          // with corrupt bytes the loader had refused. The page
          // loader stores the copy only after SHA-256 passes.
          return fetch(req);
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
