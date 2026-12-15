/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "pwa-512x512.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "pwa-192x192.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "index.html",
    "revision": "568f94d86f45543969b3956a9f45c923"
  }, {
    "url": "icon.svg",
    "revision": "46643a3fffce97d9ba5b41dcc4cefc37"
  }, {
    "url": "favicon.ico",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "assets/web-CJZNWQ0X.js",
    "revision": null
  }, {
    "url": "assets/index-DDu6zaza.js",
    "revision": null
  }, {
    "url": "assets/index-D32XSlGc.css",
    "revision": null
  }, {
    "url": "assets/automixWorker-D5j1JE1e.js",
    "revision": null
  }, {
    "url": "assets/signatures/anirudh_ravichander.png",
    "revision": null
  }, {
    "url": "assets/aistudio/file_0000000056948211bc9945da80dbe627_0a2e2ca3.png",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261213_112959_7b45c035.png",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261213_112947_7d3f3736.png",
    "revision": null
  }, {
    "url": "app-icons/icon-12-pearl-satin.png",
    "revision": "fb90f656d73c83d26bde4abcdc2832d1"
  }, {
    "url": "app-icons/icon-11-pure-white.png",
    "revision": "a43fb6569727941b5c80d6b0a93fb1aa"
  }, {
    "url": "app-icons/icon-10-glossy-rose.png",
    "revision": "d2f99ff8e0e86ea09f76f3b4bbb30a8a"
  }, {
    "url": "app-icons/icon-09-liquid-onyx.png",
    "revision": "7573b4ddc9b43c9b4c3f363aa06ca5a0"
  }, {
    "url": "app-icons/icon-08-matte-graphite.png",
    "revision": "3727a631a7610f6d54d87a6e35582a1b"
  }, {
    "url": "app-icons/icon-07-ruby-glass.png",
    "revision": "c4e2d7664af4d38f9ff146f724be3b0e"
  }, {
    "url": "app-icons/icon-06-obsidian-glow.png",
    "revision": "bcaa5424595c299b958d9cfca31b9234"
  }, {
    "url": "app-icons/icon-05-obsidian-pink.png",
    "revision": "70be2396448a53f27d492ab0bcebdc7e"
  }, {
    "url": "app-icons/icon-04-frosted-glass.png",
    "revision": "6f21bf041f39d8895e486f496c0adeab"
  }, {
    "url": "app-icons/icon-03-silver-classic.png",
    "revision": "804c55fdd873764ddadc2296fcd449b6"
  }, {
    "url": "app-icons/icon-02-crimson-glow.png",
    "revision": "2f45dbf95b91face52479bab8bdfd859"
  }, {
    "url": "app-icons/icon-01-crimson-classic.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "icon.svg",
    "revision": "46643a3fffce97d9ba5b41dcc4cefc37"
  }, {
    "url": "pwa-192x192.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "pwa-512x512.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "da94fa2b623a046b82659f6f9a9d1bde"
  }, {
    "url": "manifest.webmanifest",
    "revision": "dde67cae46533bf784129b04936cfe45"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
