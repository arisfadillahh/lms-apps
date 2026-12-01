'use client';

import { useState } from 'react';
import { activatePushNotificationsForCurrentAccount } from '@/lib/clientPushSubscription';

export default function CoachPushRegistration({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ message: string; ok: boolean } | null>(null);

  async function registerDevice() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      await activatePushNotificationsForCurrentAccount(userId);
      setResult({ message: 'Perangkat ini terdaftar untuk menerima notifikasi.', ok: true });
    } catch (error) {
      const message = error instanceof Error && error.name === 'Error'
        ? error.message
        : 'Perangkat gagal didaftarkan. Periksa koneksi atau izin notifikasi, lalu coba lagi.';
      setResult({ message, ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 space-y-2 border-b border-slate-200 pb-4">
      <button
        type="button"
        aria-disabled={busy}
        onClick={registerDevice}
        className="min-h-11 rounded-lg border border-emerald-300 px-3 py-2 text-left text-sm font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 aria-disabled:cursor-wait aria-disabled:opacity-60"
      >
        {busy ? 'Mendaftarkan perangkat…' : 'Aktifkan ulang notifikasi'}
      </button>
      <p role="status" className={result?.ok ? 'text-sm text-emerald-800' : 'text-sm text-rose-800'}>
        {result?.message}
      </p>
    </div>
  );
}
