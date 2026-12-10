export const EXTRA_CLASS_URL = 'https://clev.io/Classroom';

export const extraDateTime = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatExtraDate(value: string) {
  return `${extraDateTime.format(new Date(value))} WIB`;
}

export function extraLocalDateTime(value: string) {
  return new Date(Date.parse(value) + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export const extraStatusLabels = {
  BOOKED: 'Terdaftar',
  PRESENT: 'Hadir',
  ABSENT: 'Tidak Hadir',
  CANCELLED: 'Dibatalkan',
  UNRECORDED: 'Presensi belum dicatat',
} as const;
