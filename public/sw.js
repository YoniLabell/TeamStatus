/*
 * התראות בלבד. אין כאן טיפול ב-fetch ואין שימוש ב-cache:
 * האתר תמיד נטען מהרשת, ושום מידע אישי אינו נשמר במכשיר.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    /* הדפדפן מחייב להציג התראה גם אם ההודעה ריקה */
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "נוכחות צוות", {
      body: message.body || "יש עדכון חדש באתר",
      tag: message.tag,
      icon: "/icon-192.png",
      lang: "he",
      dir: "rtl",
      data: { url: message.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.url, self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window" });
      if (!open) return self.clients.openWindow(url.href);
      await open.focus();
      return open.navigate(url.href);
    })(),
  );
});
