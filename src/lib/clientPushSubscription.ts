async function setServiceWorkerActiveUser(userId: string | null) {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  const worker = registration.active;
  if (!worker) return;
  await new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    const finish = () => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve();
    };
    // An older worker may still receive this message without acknowledging it.
    const timeout = window.setTimeout(finish, 1500);
    channel.port1.onmessage = finish;
    worker.postMessage({ type: 'SET_ACTIVE_USER', userId }, [channel.port2]);
  });
}

function supportsPushNotifications() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function activatePushNotificationsForCurrentAccount(userId: string) {
  if (!supportsPushNotifications()) {
    throw new Error('Push tidak tersedia di browser ini. Di iPhone atau iPad, buka LMS dari ikon di Layar Utama.');
  }

  const permission = Notification.permission === 'default'
    ? await Notification.requestPermission()
    : Notification.permission;
  if (permission === 'denied') {
    throw new Error('Izin notifikasi diblokir. Izinkan notifikasi LMS di pengaturan perangkat atau browser, lalu coba lagi.');
  }
  if (permission !== 'granted') {
    throw new Error('Izin belum diberikan. Ketuk lagi dan pilih Izinkan.');
  }

  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) {
    throw new Error('Aplikasi masih disiapkan. Muat ulang halaman dan coba lagi.');
  }
  if (!await syncExistingPushSubscriptionToCurrentAccount(userId)) {
    throw new Error('Notifikasi belum tersedia di server. Coba lagi nanti.');
  }
}

export async function syncExistingPushSubscriptionToCurrentAccount(userId: string) {
  if (!supportsPushNotifications()) return false;
  await setServiceWorkerActiveUser(userId);
  if (Notification.permission !== 'granted') return false;

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  const keyResponse = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
  if (keyResponse.status === 401) throw new Error('Sesi login berakhir. Masuk lagi untuk mendaftarkan perangkat.');
  if (!keyResponse.ok) throw new Error('Pengaturan notifikasi gagal dimuat. Coba lagi.');
  const { enabled, publicKey } = await keyResponse.json();
  if (!enabled || typeof publicKey !== 'string' || !publicKey) return false;

  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(publicKey.length / 4) * 4, '=');
  const key = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const oldKey = subscription?.options.applicationServerKey;
  const keyChanged = oldKey && (
    oldKey.byteLength !== key.length || new Uint8Array(oldKey).some((byte, index) => byte !== key[index])
  );
  const expiresAt = subscription?.expirationTime;
  if (subscription && (keyChanged || (expiresAt != null && expiresAt <= Date.now()))) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });

  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (response.status === 401) throw new Error('Sesi login berakhir. Masuk lagi untuk mendaftarkan perangkat.');
  if (!response.ok) throw new Error('Perangkat gagal didaftarkan untuk notifikasi. Coba lagi.');
  return true;
}

export async function detachPushSubscriptionFromCurrentAccount() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

  await setServiceWorkerActiveUser(null);

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const response = await fetch('/api/push/subscribe', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
    keepalive: true,
  });
  if (!response.ok) {
    await subscription.unsubscribe().catch(() => false);
    throw new Error('Push subscription account detach failed');
  }
}
