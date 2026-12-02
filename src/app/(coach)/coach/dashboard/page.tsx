import { Suspense } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import { getSessionOrThrow } from '@/lib/auth';
import { getCoachClassesWithBlocks, getAllCoachSessions, getPendingLessonEvaluationsForCoach } from '@/lib/services/coach';
import { classesDao, makeUpTasksDao } from '@/lib/dao';
import CalendarModal from '@/components/coach/CalendarModal';
import SubstituteBadge from '@/components/coach/SubstituteBadge';
import MitraBadge from '@/components/coach/MitraBadge';
import WeeklyScheduleClient from './WeeklyScheduleClient';
import HeroCountdownClient from './HeroCountdownClient';
import CoachDraftReportsAlert from './CoachDraftReportsAlert';
import CoachPortfolioReviewAlert from './CoachPortfolioReviewAlert';
import TrialClassSchedule from './TrialClassSchedule';
import { StaggerContainer, StaggerItem } from '@/components/animations/StaggerContainer';
import { listActionableTrialClassesForCoach } from '@/lib/dao/trialClassDao';
import MobilePwaOnboardingCard from '@/components/pwa/MobilePwaOnboardingCard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function dashboardData<T>(request: Promise<T[]>, label: string): Promise<T[]> {
    return request.catch((error) => {
        console.error(`[CoachDashboardPage] Failed to load ${label}`, error);
        return [];
    });
}

export default async function CoachDashboardPage() {
    const session = await getSessionOrThrow();
    const { user } = session;
    const ownClasses = classesDao.listClassesForCoach(user.id);
    const classes = dashboardData(getCoachClassesWithBlocks(user.id, ownClasses), 'classes');
    const sessions = dashboardData(getAllCoachSessions(user.id, ownClasses), 'sessions');
    const makeUpTasks = dashboardData(makeUpTasksDao.listTasksForCoach(user.id), 'make-up tasks');
    const pendingLessons = dashboardData(getPendingLessonEvaluationsForCoach(user.id, ownClasses), 'pending lesson evaluations');
    const trials = dashboardData(listActionableTrialClassesForCoach(session.user.id), 'trial classes');

    const activeSessions = await sessions;
    const today = new Date();
    const ninetyMinsAgo = new Date(today.getTime() - 90 * 60 * 1000);

    const upcomingSessions = activeSessions.filter(s =>
        new Date(s.date_time) >= ninetyMinsAgo && s.status === 'SCHEDULED'
    ).sort((a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());

    const nextSession = upcomingSessions[0] || null;

    return (
        <>
            <style>{`
                @keyframes float-up {
                    0%   { transform: translateY(0) rotate(0deg);   opacity: 0; }
                    20%  { opacity: 0.15; }
                    80%  { opacity: 0.15; }
                    100% { transform: translateY(-100px) rotate(20deg); opacity: 0; }
                }
                @keyframes float-down {
                    0%   { transform: translateY(0) rotate(0deg);    opacity: 0; }
                    20%  { opacity: 0.1; }
                    80%  { opacity: 0.1; }
                    100% { transform: translateY(100px) rotate(-15deg); opacity: 0; }
                }
                .animate-float-1 { animation: float-up   12s linear infinite; }
                .animate-float-2 { animation: float-down 15s linear infinite; }
                .animate-float-3 { animation: float-up   18s linear infinite; }
                .animate-float-4 { animation: float-down 20s linear infinite; }
            `}</style>

            <StaggerContainer className="mt-8">
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_clamp(17rem,33%,22.5rem)]">
                    <div className="@container grid min-w-0 gap-4">
                        <StaggerItem className="min-w-0">
                            <section>
                                <div className="bg-gradient-to-r from-[#0f172a] to-[#1e3a5f] rounded-3xl p-4 sm:p-5 text-white shadow-lg shadow-slate-900/15 relative overflow-hidden group border border-white/5">
                                    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none opacity-40">
                                        {/* Far layer - tiny, blurry, slow */}
                                        <div className="absolute top-0 left-0 w-full h-[200%] animate-marquee-up-slow">
                                            <div className="absolute top-0 w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-400/15 top-[20%] left-[8%] blur-[3px]" style={{ fontSize: '28px' }}>video_call</span>
                                                <span className="material-symbols-outlined absolute text-white/10 top-[55%] right-[12%] blur-[3px]" style={{ fontSize: '32px' }}>data_object</span>
                                            </div>
                                            <div className="absolute top-[50%] w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-400/15 top-[20%] left-[8%] blur-[3px]" style={{ fontSize: '28px' }}>video_call</span>
                                                <span className="material-symbols-outlined absolute text-white/10 top-[55%] right-[12%] blur-[3px]" style={{ fontSize: '32px' }}>data_object</span>
                                            </div>
                                        </div>
                                        {/* Mid layer */}
                                        <div className="absolute top-0 left-0 w-full h-[200%] animate-marquee-up-medium">
                                            <div className="absolute top-0 w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-400/20 top-[30%] left-[55%] blur-[1px]" style={{ fontSize: '52px' }}>terminal</span>
                                                <span className="material-symbols-outlined absolute text-white/15 top-[65%] right-[8%] blur-[2px]" style={{ fontSize: '44px' }}>hub</span>
                                            </div>
                                            <div className="absolute top-[50%] w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-400/20 top-[30%] left-[55%] blur-[1px]" style={{ fontSize: '52px' }}>terminal</span>
                                                <span className="material-symbols-outlined absolute text-white/15 top-[65%] right-[8%] blur-[2px]" style={{ fontSize: '44px' }}>hub</span>
                                            </div>
                                        </div>
                                        {/* Near layer - large, sharp, fast */}
                                        <div className="absolute top-0 left-0 w-full h-[200%] animate-marquee-up-fast">
                                            <div className="absolute top-0 w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-500/25 top-[15%] left-[5%]" style={{ fontSize: '75px' }}>terminal</span>
                                                <span className="material-symbols-outlined absolute text-white/20 top-[55%] right-[8%]" style={{ fontSize: '80px' }}>webhook</span>
                                            </div>
                                            <div className="absolute top-[50%] w-full h-1/2">
                                                <span className="material-symbols-outlined absolute text-emerald-500/25 top-[15%] left-[5%]" style={{ fontSize: '75px' }}>terminal</span>
                                                <span className="material-symbols-outlined absolute text-white/20 top-[55%] right-[8%]" style={{ fontSize: '80px' }}>webhook</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="absolute top-0 right-0 -mt-8 -mr-8 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl"></div>

                                    <div className="relative z-10 w-full">
                                        {nextSession ? (
                                            <>
                                                {/* Background Particles now strictly handled in the master layers above */}
                                                <HeroCountdownClient session={nextSession} />
                                            </>
                                        ) : (
                                            <div className="text-center w-full py-4">
                                                <h2 className="text-2xl font-bold mb-2">Belum ada sesi mendatang</h2>
                                                <p className="text-slate-400">Anda dapat bersantai atau mengecek tugas susulan.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </section>
                        </StaggerItem>
                        <Suspense fallback={null}><CoachDraftReportsAlert coachId={user.id} ownClasses={ownClasses} /></Suspense>
                        <Suspense fallback={null}><CoachPortfolioReviewAlert coachId={user.id} /></Suspense>
                        <MobilePwaOnboardingCard role="COACH" />
                    </div>

                    <StaggerItem className="min-w-0">
                        <aside className="bg-white rounded-3xl border border-slate-100 shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] flex flex-col h-full lg:max-h-[300px] overflow-hidden">
                            <div className="px-5 py-3 border-b border-slate-50 flex items-center justify-between">
                                <div>
                                    <h3 className="font-extrabold text-brand-deep">Next Schedule</h3>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
                                        JADWAL MENDATANG
                                    </p>
                                </div>
                                <CalendarModal
                                    sessions={activeSessions}
                                    triggerClassName="bg-brand-surface p-2 rounded-xl text-emerald-600 flex items-center justify-center hover:bg-emerald-50 transition-colors"
                                    triggerText={<span className="material-symbols-outlined text-xl">view_week</span>}
                                />
                            </div>
                            <Suspense fallback={<div className="min-h-32" aria-hidden="true" />}>
                                <WeeklySchedule sessions={activeSessions} classes={classes} />
                            </Suspense>
                        </aside>
                    </StaggerItem>

                    <Suspense fallback={null}><DashboardTrials trials={trials} /></Suspense>
                    <Suspense fallback={null}>
                        <DashboardOverview classes={classes} makeUpTasks={makeUpTasks} pendingLessons={pendingLessons} />
                    </Suspense>
                </div>
            </StaggerContainer>
        </>
    );
}

type ClassesRequest = ReturnType<typeof getCoachClassesWithBlocks>;

async function WeeklySchedule({ sessions, classes }: {
    sessions: Awaited<ReturnType<typeof getAllCoachSessions>>;
    classes: ClassesRequest;
}) {
    const summaries = await classes;
    return <WeeklyScheduleClient sessions={sessions} classes={summaries.map(({ classId, studentsCount }) => ({ classId, studentsCount }))} />;
}

async function DashboardTrials({ trials }: { trials: ReturnType<typeof listActionableTrialClassesForCoach> }) {
    const upcomingTrials = await trials;
    if (upcomingTrials.length === 0) return null;

    return (
        <StaggerItem className="lg:col-span-2">
            <TrialClassSchedule trials={upcomingTrials} />
        </StaggerItem>
    );
}

async function DashboardOverview({ classes: classesRequest, makeUpTasks, pendingLessons }: {
    classes: ClassesRequest;
    makeUpTasks: ReturnType<typeof makeUpTasksDao.listTasksForCoach>;
    pendingLessons: ReturnType<typeof getPendingLessonEvaluationsForCoach>;
}) {
    const [classes, tasks, evaluations] = await Promise.all([classesRequest, makeUpTasks, pendingLessons]);
    const pendingMakeUpCount = tasks.filter(t => t.status === 'SUBMITTED').length;
    const totalStudents = classes.reduce((acc, cls) => acc + (cls.studentsCount || 0), 0);
    return (
        <>
            <StaggerItem className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:col-span-2">
                <div className="bg-white p-6 rounded-3xl shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] border border-slate-100">
                    <div className="flex justify-between items-start mb-4">
                        <span className="p-2 bg-blue-50 text-blue-600 rounded-lg material-symbols-outlined">groups</span>
                        <span className="text-xs font-bold text-emerald-600 flex items-center">+4.2% <span className="material-symbols-outlined text-xs">trending_up</span></span>
                    </div>
                    <p className="text-slate-400 font-bold uppercase tracking-widest text-[10px]">Total Siswa Bimbingan</p>
                    <h3 className="text-2xl font-extrabold text-brand-deep mt-1">{totalStudents}</h3>
                </div>
                <div className="bg-white p-6 rounded-3xl shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] border border-slate-100">
                    <div className="flex justify-between items-start mb-4">
                        <span className="p-2 bg-orange-50 text-orange-600 rounded-lg material-symbols-outlined">pending_actions</span>
                    </div>
                    <p className="text-slate-400 font-bold uppercase tracking-widest text-[10px]">Tugas Perlu Review</p>
                    <h3 className="text-2xl font-extrabold text-brand-deep mt-1">{pendingMakeUpCount}</h3>
                </div>
                <div className="bg-white p-6 rounded-3xl shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] border border-slate-100">
                    <div className="flex justify-between items-start mb-4">
                        <span className="p-2 bg-emerald-50 text-emerald-600 rounded-lg material-symbols-outlined">library_add_check</span>
                    </div>
                    <p className="text-slate-400 font-bold uppercase tracking-widest text-[10px]">Menunggu Penilaian</p>
                    <h3 className="text-2xl font-extrabold text-brand-deep mt-1">{evaluations.length}</h3>
                </div>
            </StaggerItem>

            <StaggerItem className="bg-white rounded-3xl shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] border border-slate-100 overflow-hidden lg:col-span-2">
                <div className="p-6">
                    <div className="flex items-center justify-between mb-8">
                        <h2 className="text-lg font-extrabold text-brand-deep flex items-center gap-2">
                            <span className="material-symbols-outlined text-emerald-600">school</span>
                            Manajemen Kelas
                        </h2>
                        <Link href="/coach/classes" className="text-slate-500 font-bold text-xs flex items-center gap-1 hover:text-brand-deep transition-colors">
                            Kelola Semua Kelas <span className="material-symbols-outlined text-sm">arrow_forward</span>
                        </Link>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {classes.slice(0, 4).length > 0 ? classes.slice(0, 4).map(cls => (
                            <Link href={`/coach/classes/${cls.classId}`} key={cls.classId} className="block border border-slate-100 rounded-2xl p-5 hover:border-emerald-500/30 hover:shadow-md transition-all group bg-white">
                                <div className="flex justify-between items-start mb-4">
                                    <div>
                                        <h3 className="font-bold text-brand-deep group-hover:text-emerald-600 transition-colors">
                                            {cls.name}
                                        </h3>
                                        {cls.isSubstitute && <SubstituteBadge coachName={cls.replacedCoachName} />}
                                        {cls.isMitraSession && <MitraBadge />}
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">
                                            {cls.nextSessionDate ? format(new Date(cls.nextSessionDate), 'EEEE, HH:mm', { locale: localeId }) : 'Belum Ada Jadwal'}
                                        </p>
                                    </div>
                                    <span className="px-2.5 py-1 bg-emerald-50 text-emerald-600 text-[10px] font-bold rounded-full">{cls.type === 'EKSKUL' ? 'Ekskul' : 'Weekly'}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-4 border-t border-slate-50 pt-4">
                                    <div>
                                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                            {cls.type === 'EKSKUL' ? 'Lesson Saat Ini' : 'Block Saat Ini'}
                                        </p>
                                        <p className="text-xs font-bold text-brand-slate flex items-center gap-1">
                                            <span className="material-symbols-outlined text-sm text-emerald-600">deployed_code</span>
                                            {cls.currentBlock ? cls.currentBlock.name : 'Unknown'}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">Jumlah Anak</p>
                                        <p className="text-xs font-bold text-brand-slate flex items-center gap-1">
                                            <span className="material-symbols-outlined text-sm text-emerald-600">person</span>
                                            {cls.studentsCount || 0} Siswa
                                        </p>
                                    </div>
                                </div>
                            </Link>
                        )) : (
                            <div className="col-span-1 md:col-span-2 text-center py-6 text-slate-400">
                                Belum ada kelas yang terdaftar.
                            </div>
                        )}
                    </div>
                </div>
            </StaggerItem>
        </>
    );
}
