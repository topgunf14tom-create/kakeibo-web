/*
 * レシート家計簿 Web版の Service Worker：プッシュ通知だけを扱う（オフラインのキャッシュはしない＝更新がすぐ反映される）。
 * 通知は家計簿連携スクリプトが Firebase Cloud Messaging で送る（データだけのメッセージ：title・body・page）。
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { data: { body: e.data?.text() ?? "" } }; }
  // FCM の形（{ data: {...}, notification: {...} }）と、そのままの形の両方に対応する
  const data = d.data ?? d;
  const n = d.notification ?? {};
  const title = n.title ?? data.title ?? "家計簿";
  const body = n.body ?? data.body ?? "";
  const page = data.page ?? "";
  const scope = self.registration.scope;
  // iPhone は、プッシュのたびに必ず通知を出す必要がある
  e.waitUntil(self.registration.showNotification(title, {
    body, icon: scope + "icons/icon-192.png", badge: scope + "icons/icon-192.png", tag: data.tag || undefined,
    data: { url: scope + (page ? "#" + page : "") },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url ?? self.registration.scope;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); if ("navigate" in c) await c.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
