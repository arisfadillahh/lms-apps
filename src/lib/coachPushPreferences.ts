import type { Json } from '@/types/supabase';

export const coachPushPreferenceKeys = [
  'scheduleChanges', 'substitute', 'classTransfers', 'trial', 'extraClass', 'reportRevision',
  'payroll', 'activityReview', 'attendanceCorrection', 'broadcast',
] as const;

export type CoachPushPreference = typeof coachPushPreferenceKeys[number];
export type CoachPushPreferences = Record<CoachPushPreference, boolean>;

export const coachPushPreferenceLabels: Record<CoachPushPreference, { label: string; detail: string }> = {
  scheduleChanges: { label: 'Perubahan jadwal kelas', detail: 'Jadwal berubah atau sesi dibatalkan' },
  substitute: { label: 'Penugasan coach pengganti', detail: 'Ditugaskan menggantikan sesi' },
  classTransfers: { label: 'Perpindahan Coder', detail: 'Coder pindah dari atau ke kelas Anda' },
  trial: { label: 'Trial class', detail: 'Penugasan, pembatalan, dan trial yang tidak dilanjutkan' },
  extraClass: { label: 'Extra Class', detail: 'Pendaftaran dan pembatalan peserta untuk jadwal Anda' },
  reportRevision: { label: 'Revisi rapor', detail: 'Admin meminta revisi rapor' },
  payroll: { label: 'Rekap, slip gaji, dan reimbursement', detail: 'Dokumen atau pengingat dari Finance' },
  activityReview: { label: 'Pengajuan aktivitas', detail: 'Pengajuan disetujui atau ditolak' },
  attendanceCorrection: { label: 'Koreksi absensi', detail: 'Pembaruan status pengajuan koreksi' },
  broadcast: { label: 'Pengumuman admin', detail: 'Broadcast yang ditujukan ke coach' },
};

export function isCoachPushEnabled(preferences: Json | undefined, key: CoachPushPreference): boolean {
  const saved = preferences && typeof preferences === 'object' && !Array.isArray(preferences)
    ? preferences[key]
    : undefined;
  return typeof saved === 'boolean' ? saved : key !== 'attendanceCorrection';
}
