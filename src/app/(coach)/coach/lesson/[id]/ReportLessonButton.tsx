'use client';

import { useId, useState, type FormEvent } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

type ReportLessonButtonProps = {
    lessonId: string;
    lessonTitle: string;
    coachId: string;
    lessonSource?: 'WEEKLY' | 'EKSKUL';
};

const REPORT_TYPES = [
    { value: 'TOO_DIFFICULT', label: 'Terlalu Sulit' },
    { value: 'UNCLEAR', label: 'Materi Kurang Jelas' },
    { value: 'BUG', label: 'Ada Bug/Error' },
    { value: 'OUTDATED', label: 'Materi Sudah Tidak Relevan' },
    { value: 'OTHER', label: 'Lainnya' },
];
const fieldColors = { color: '#0f172a', backgroundColor: '#ffffff', WebkitTextFillColor: '#0f172a' };

export default function ReportLessonButton({ lessonId, lessonTitle, lessonSource = 'WEEKLY' }: ReportLessonButtonProps) {
    const formId = useId();
    const [open, setOpen] = useState(false);
    const [isSending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState<string | null>(null);

    function changeOpen(nextOpen: boolean) {
        if (isSending) return;
        setOpen(nextOpen);
        setSent(false);
        setError(null);
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (isSending) return;
        const fields = new FormData(event.currentTarget);
        const reportType = String(fields.get('reportType') ?? '');
        const description = String(fields.get('description') ?? '').trim();

        if (description.length < 3) {
            setError('Isi deskripsi dengan minimal 3 karakter.');
            return;
        }

        setError(null);
        setSending(true);
        try {
            const response = await fetch('/api/coach/lesson-reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lessonTemplateId: lessonId, lessonSource, reportType, description }),
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                setError(data.error || 'Laporan belum terkirim. Coba lagi.');
                return;
            }
            setSent(true);
        } catch {
            setError('Laporan belum terkirim. Periksa koneksi lalu coba lagi.');
        } finally {
            setSending(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={changeOpen}>
            <DialogTrigger asChild>
                <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm font-semibold text-rose-300 transition-colors hover:bg-rose-500/20">
                    <span aria-hidden="true" className="material-symbols-outlined text-lg">flag</span>
                    Laporkan Masalah Lesson
                </button>
            </DialogTrigger>
            <DialogContent overlayClassName="z-[1100]" className="z-[1100] max-h-[calc(100dvh-2rem)] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Laporkan Masalah Lesson</DialogTitle>
                    <DialogDescription>{lessonTitle}</DialogDescription>
                </DialogHeader>

                {sent ? (
                    <div className="space-y-4">
                        <p className="font-semibold text-emerald-700" role="status">Laporan berhasil dikirim ke Admin.</p>
                        <button type="button" onClick={() => changeOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">Tutup</button>
                    </div>
                ) : (
                    <form onSubmit={submit} className="space-y-4 text-slate-900">
                        <div className="space-y-2">
                            <label htmlFor={`${formId}-type`} className="block text-sm font-semibold">Jenis Masalah</label>
                            <select id={`${formId}-type`} name="reportType" required disabled={isSending} style={fieldColors} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900">
                                <option value="">Pilih jenis masalah</option>
                                {REPORT_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor={`${formId}-description`} className="block text-sm font-semibold">Deskripsi Masalah</label>
                            <textarea id={`${formId}-description`} name="description" required minLength={3} maxLength={1000} disabled={isSending}
                                rows={4} placeholder="Contoh: tautan slide tidak bisa dibuka." style={fieldColors}
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-500" />
                        </div>
                        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p>}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" disabled={isSending} onClick={() => changeOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">Batal</button>
                            <button type="submit" disabled={isSending} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-60">
                                {isSending ? 'Mengirim...' : 'Kirim Masalah Lesson'}
                            </button>
                        </div>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}
