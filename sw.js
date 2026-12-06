// TRPG PDF Workspace - Service Worker
// 方針：アプリ本体（index.html など同じサイトのファイル）は「ネットワーク優先」。
//       開くたびにGitHubから最新を取得し、オフライン／通信が遅いときだけ保存済みのものを使う。
//       PDF.jsなどの外部ライブラリ（バージョン固定のURL）は「キャッシュ優先」。
// ※ 作業内容（PDF・注釈・メモ・ショートカット）はIndexedDBに保存されており、このキャッシュとは無関係なので、更新しても消えません。
const CACHE_NAME = 'trpg-pdf-workspace-v1.0.10';
const NETWORK_TIMEOUT_MS = 4000; // これ以上待っても応答がなければ保存済みのファイルで起動
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png'];
const CDN = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs',
  'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE.map(url => new Request(url, {cache: 'reload'}))); // ブラウザの古いHTTPキャッシュを避けて最新を取得
    await Promise.all(CDN.map(async url => {
      try { const response = await fetch(url, {mode:'cors'}); if (response.ok) await cache.put(url, response); }
      catch (e) { /* CDNが利用できない場合もアプリ本体の導入は続行 */ }
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))); // 古い版のキャッシュを削除
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin === self.location.origin) event.respondWith(networkFirst(event));
  else event.respondWith(cacheFirst(request));
});
async function networkFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_NAME);
  const hasQuery = !!new URL(request.url).search;
  // cache:'no-cache' ＝ GitHub Pagesの短期キャッシュに頼らず、毎回サーバーに最新かどうかを確認する
  const network = fetch(request, {cache: 'no-cache'}).then(response => {
    if (response && response.ok && response.type === 'basic' && !hasQuery) cache.put(request, response.clone()).catch(() => {});
    return response;
  });
  event.waitUntil(network.catch(() => {})); // タイムアウト後も裏で最新を取得してキャッシュを更新
  let timer, response = null;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS); });
  try { response = await Promise.race([network, timeout]); } catch (e) { /* オフライン */ }
  clearTimeout(timer);
  if (response && response.ok) return response;
  const cached = await cache.match(request, {ignoreSearch: true}) || (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
  if (cached) return cached;
  return response || network; // 保存済みがなければネットワークの結果を待つ
}
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request) || await cache.match(request.url);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && request.mode === 'cors') cache.put(request, response.clone()).catch(() => {});
  return response;
}
