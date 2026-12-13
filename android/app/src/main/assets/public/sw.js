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
    "revision": "5694bc831a721d969db054821f4eca9b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "be7d95689f381f5ab2415bf6277ca79d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "cf766d80cd4a0d698f3080456f338262"
  }, {
    "url": "index.html",
    "revision": "02e00275af2d045eaba81fa0fbd1bcc8"
  }, {
    "url": "icon.svg",
    "revision": "46643a3fffce97d9ba5b41dcc4cefc37"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8b975f2cfd9a33620a992b61657276ed"
  }, {
    "url": "assets/web-Bnk8NytW.js",
    "revision": null
  }, {
    "url": "assets/index-BDvSJvBh.js",
    "revision": null
  }, {
    "url": "assets/index-6fKYjwX-.css",
    "revision": null
  }, {
    "url": "assets/automixWorker-D5j1JE1e.js",
    "revision": null
  }, {
    "url": "assets/signatures/anirudh_ravichander.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_f0a62626.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_d68acdb2.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_c3faa55a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_ba276be9.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_b5f8a81b.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_a5a84f1a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_8fcbad38.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_6b587f40.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_679343a1.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_651c9feb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_29b2ba3e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_229ac4ce.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_028e2c69.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026_1210_211314_1140e9f5.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026_1206_205414_f84245ff.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-09_214835_a8bcd079.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-09_214828_0cce517b.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-09_214821_ba7a65fe.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-09_214815_4dfa49f5.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020701_988d012d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020644_6097ee24.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020630_69e37f18.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020619_3d2ef16d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020608_8247baba.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-08_020046_11d39055.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_202738_2380e200.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_202731_d2d29921.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_202719_59024e5d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_021515_8e92baaa.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_021457_5fdad28e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-07_021330_0ae9d3bb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/ChatGPT_Image_Dec_7__2026__08_39_46_PM-3_f9173403.png",
    "revision": null
  }, {
    "url": "assets/aistudio/ChatGPT_Image_Dec_7__2026__08_39_45_PM-2_6f009871.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8b975f2cfd9a33620a992b61657276ed"
  }, {
    "url": "icon.svg",
    "revision": "46643a3fffce97d9ba5b41dcc4cefc37"
  }, {
    "url": "pwa-192x192.png",
    "revision": "cf766d80cd4a0d698f3080456f338262"
  }, {
    "url": "pwa-512x512.png",
    "revision": "be7d95689f381f5ab2415bf6277ca79d"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "5694bc831a721d969db054821f4eca9b"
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
