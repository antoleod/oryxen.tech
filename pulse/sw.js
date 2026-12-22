// The three constants below are filled in by scripts/patch-web-build.js.
const BASE = '/pulse';
const VERSION = '11d635a10fc8';
const PRECACHE = ["/pulse/","/pulse/_expo/static/js/web/AlbumDetailScreen-4f5e571dccc97b56874c93c76fea2088.js","/pulse/_expo/static/js/web/CleanSongsScreen-6e6bbfe5fff5d631c3c47d196907bac5.js","/pulse/_expo/static/js/web/DiscoverHomeScreen-ca178fb40f0e8d66e827c8ec5585132d.js","/pulse/_expo/static/js/web/DiscoverSearchScreen-79c84a9fd11549519784bdd0968f8e1c.js","/pulse/_expo/static/js/web/DownloadQueueScreen-575b6be0bef8f2de3d1daa492b00a2b5.js","/pulse/_expo/static/js/web/ModesScreen-2cd1c6bcbf33baa34810e90090964d8b.js","/pulse/_expo/static/js/web/PlaylistDetailScreen-776f22eb30abd4160308a9a11362ab52.js","/pulse/_expo/static/js/web/ProblemTracksScreen-e0a088de10b23db3b3cf164d2744e60d.js","/pulse/_expo/static/js/web/ScannerScreen-5642a5c4b34ffab7501bec9836307285.js","/pulse/_expo/static/js/web/SettingsHubScreen-db2f9e172ea8f70aa330b6e7923d7cc9.js","/pulse/_expo/static/js/web/SkippedSongsScreen-a02c9aec9ea4a9f65d1161b807fbc3e6.js","/pulse/_expo/static/js/web/SourceSettingsScreen-b3885a74b303bbba5bb5473cb96d0f65.js","/pulse/_expo/static/js/web/StatsScreen-dfdfa894335866d1fb591566485f4ed8.js","/pulse/_expo/static/js/web/TrackListScreen-c8092ecc6109c8e1e189e49285b3679c.js","/pulse/_expo/static/js/web/YouTubeScreen-018b42a565416e5bc0a8e19163e37062.js","/pulse/_expo/static/js/web/__common-3d2cd917012fbdffa0ec925ec226fd13.js","/pulse/_expo/static/js/web/__expo-metro-runtime-ea47b717f89e3e290956da6f9acce0d9.js","/pulse/_expo/static/js/web/index-fa1856f2d4d2a52398c2d240fd7f046a.js","/pulse/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.b4eb097d35f44ed943676fd56f6bdc51.ttf","/pulse/favicon.ico","/pulse/icons/icon-192.png","/pulse/icons/icon-512.png","/pulse/manifest.json"];

const PREFIX = 'pulseone-';
const CACHE_NAME = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // Other apps live on the same domain: only ever delete our own caches.
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Covers, audio previews and catalogue searches go straight to the network.
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE + '/')) return;

  // Pages: network first so a new version shows up, cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(BASE + '/')));
    return;
  }

  // Build files carry a hash in their name, so a cached copy is never stale.
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((res) => {
      if (res.ok && /\/(_expo\/static|assets)\//.test(url.pathname)) {
        const clone = res.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)));
      }
      return res;
    }))
  );
});
