
import { attendanceDao, classesDao, reportsDao, sessionsDao, usersDao } from '@/lib/dao';
import type { ClassBlockRecord } from '@/lib/dao/classesDao';
import { computeLessonSchedule, formatLessonTitle } from '@/lib/services/lessonScheduler';
import { getSoftwareByBlockId } from '@/lib/dao/blockSoftwareDao';
import { mergeCoachClassesById, pickNextCoachSession, pickRelevantCoachSessions } from '@/lib/services/coachClassSummary';
import { filterEvaluationEnrollmentsForSession } from '@/lib/services/enrollmentEligibility';
import { isCoachEvaluationBlockActive, isRegularReportWindowActive } from '@/lib/services/reportWindows';
import { coachTeachingBadge } from './coachTeachingBadge';

type SoftwareInfo = {
  id: string;
  name: string;
  version: string | null;
  installation_url: string | null;
  access_info: string | null;
};

type CoachClassSummary = {
  classId: string;
  name: string;
  type: 'WEEKLY' | 'EKSKUL';
  nextSessionDate?: string | null;
  nextLesson?: {
    title: string;
    slideUrl?: string | null;
    lessonTemplateId?: string | null;
  } | null;
  currentBlock?: {
    id?: string;
    name?: string | null;
    startDate: string;
    endDate: string;
    software?: SoftwareInfo[];
  } | null;
  upcomingBlock?: { name?: string | null; startDate: string; endDate: string } | null;
  isSubstitute?: boolean; // New flag
  replacedCoachName?: string;
  isMitraSession?: boolean;
  studentsCount?: number;
};

function pickBlock(blocks: (ClassBlockRecord & { block_name?: string | null })[], status: ClassBlockRecord['status']) {
  const block = blocks
    .filter((item) => item.status === status)
    .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())[0];
  if (!block) {
    return null;
  }
  return {
    id: block.block_id,
    name: block.block_name ?? null,
    startDate: block.start_date,
    endDate: block.end_date,
  };
}

type CoachClassesRequest = ReturnType<typeof classesDao.listClassesForCoach>;

export async function getCoachClassesWithBlocks(coachId: string, ownClassesRequest?: CoachClassesRequest): Promise<CoachClassSummary[]> {
  const isMitraSession = await coachTeachingBadge(coachId);
  const [ownClasses, subClasses] = await Promise.all([
    (ownClassesRequest ?? classesDao.listClassesForCoach(coachId)),
    classesDao.listClassesWhereCoachIsSubstitute(coachId)
  ]);

  const classes = mergeCoachClassesById(ownClasses, subClasses);

  return Promise.all(
    classes.map(async (klass) => {
      const isMainCoach = klass.coach_id === coachId; // Determine logic here early to use if needed

      const [blocks, sessions, lessonMap] = await Promise.all([
        classesDao.getClassBlocks(klass.id),
        sessionsDao.listSessionsByClass(klass.id),
        computeLessonSchedule(klass.id, klass.level_id, klass.ekskul_lesson_plan_id),
      ]);

      const currentBlockData = pickBlock(blocks, 'CURRENT');
      const upcomingBlock = pickBlock(blocks, 'UPCOMING');

      // Fetch software for current block
      let currentBlock = null;
      if (currentBlockData) {
        const software = currentBlockData.id ? await getSoftwareByBlockId(currentBlockData.id) : [];
        currentBlock = {
          ...currentBlockData,
          software: software.map(s => ({
            id: s.id,
            name: s.name,
            version: s.version,
            installation_url: s.installation_url,
            access_info: s.access_info,
          })),
        };
      }

      const relevantSessions = pickRelevantCoachSessions(sessions, isMainCoach, coachId)
        .filter((session) => session.status !== 'CANCELLED')
        .sort((a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());
      const nextSession = pickNextCoachSession(
        relevantSessions.filter((session) => session.status !== 'COMPLETED'),
      );
      const displaySession = nextSession ?? relevantSessions[relevantSessions.length - 1];

      let nextLesson = null;
      if (displaySession) {
        const slot = lessonMap.get(displaySession.id);
        if (slot) {
          nextLesson = {
            title: formatLessonTitle(slot),
            slideUrl: slot.lessonTemplate.slide_url,
            lessonTemplateId: slot.lessonTemplate.id,
          };
        }
      }
      if (klass.type === 'EKSKUL' && displaySession && nextLesson) {
        currentBlock = {
          name: nextLesson.title,
          startDate: displaySession.date_time,
          endDate: displaySession.date_time,
          software: [],
        };
      }

      const enrollments = await classesDao.listEnrollmentsByClass(klass.id);
      const activeEnrollments = enrollments.filter(e => e.status === 'ACTIVE');

      return {
        classId: klass.id,
        name: klass.name,
        type: klass.type,
        nextSessionDate: displaySession?.date_time ?? null,
        isMitraSession: displaySession ? await isMitraSession(displaySession, klass) : false,
        nextLesson,
        currentBlock,
        upcomingBlock,
        isSubstitute: !isMainCoach, // Set flag
        replacedCoachName: !isMainCoach ? (await usersDao.getUserById(klass.coach_id))?.full_name : undefined,
        studentsCount: activeEnrollments.length,
      };
    }),
  );
}

export type ExtendedSession = import('@/lib/dao/sessionsDao').SessionRecord & {
  isMitraSession?: boolean;
  isSubstitute?: boolean;
  replacedCoachName?: string;
  class_name?: string;
  lesson?: {
    id: string;
    title: string;
    block_name: string;
    slide_url: string | null;
    example_url: string | null;
  } | null;
};

export async function getAllCoachSessions(coachId: string, ownClassesRequest?: CoachClassesRequest): Promise<ExtendedSession[]> {
  const isMitraSession = await coachTeachingBadge(coachId);
  const classes = await (ownClassesRequest ?? classesDao.listClassesForCoach(coachId));

  const ownSessionsPromises = classes.map(async (klass) => {
    const [sessions, lessonMap] = await Promise.all([
      sessionsDao.listSessionsByClass(klass.id),
      computeLessonSchedule(klass.id, klass.level_id, klass.ekskul_lesson_plan_id),
    ]);

    return sessions.map((session) => {
      const lessonSlot = session.status !== 'CANCELLED' ? lessonMap.get(session.id) : null;
      return {
        ...session,
        class_name: klass.name,
        lesson: lessonSlot
          ? {
            id: lessonSlot.lessonTemplate.id,
            title: formatLessonTitle(lessonSlot),
            block_name: lessonSlot.block.name ?? 'Unknown Block',
            slide_url: lessonSlot.lessonTemplate.slide_url,
            example_url: lessonSlot.lessonTemplate.example_url,
          }
          : null,
      };
    });
  });

  const [ownSessionsNested, subSessions] = await Promise.all([
    Promise.all(ownSessionsPromises),
    getSubstituteSessions(coachId)
  ]);

  const allSessions: ExtendedSession[] = [...ownSessionsNested.flat(), ...subSessions];
  const classIds = [...new Set(allSessions.map(s => s.class_id))];
  const badgeClasses = new Map(await Promise.all(classIds.map(async id => [id, await classesDao.getClassById(id)] as const)));
  for (const session of allSessions) {
    const klass = badgeClasses.get(session.class_id);
    session.isMitraSession = klass ? await isMitraSession(session, klass) : false;
  }

  // Sort by date
  return allSessions.sort((a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());
}

// Function to get sessions where the coach is a substitute, mapped to ExtendedSession
async function getSubstituteSessions(coachId: string): Promise<ExtendedSession[]> {
  const subSessions = await sessionsDao.listAllSubstituteSessions(coachId);

  if (subSessions.length === 0) return [];

  // We need lesson info for these sessions
  // Groub by class to minimize computeLessonSchedule calls
  const sessionsByClass: Record<string, typeof subSessions> = {};
  subSessions.forEach(s => {
    if (!sessionsByClass[s.class_id]) sessionsByClass[s.class_id] = [];
    sessionsByClass[s.class_id].push(s);
  });

  const results = await Promise.all(
    Object.keys(sessionsByClass).map(async (classId) => {
      const classSessions = sessionsByClass[classId];
      // We need the levelId for computeLessonSchedule. 
      // Fortunately subSessions (CoachSessionRow) has class_name but not levelId.
      // We might need to fetch the class or just accept that title formatting might be imperfect if we lack levelId?
      // Actually computeLessonSchedule needs classId. It internally fetches template info if we don't pass optional args? 
      // No, computeLessonSchedule(classId, levelId) 
      // We need to fetch the class to get levelId.
      const classRecord = await classesDao.getClassById(classId);
      if (!classRecord) return [];
      const replacedCoach = await usersDao.getUserById(classRecord.coach_id);

      const lessonMap = await computeLessonSchedule(
        classId,
        classRecord.level_id,
        classRecord.ekskul_lesson_plan_id,
      );

      return classSessions.map(session => {
        const lessonSlot = session.status !== 'CANCELLED' ? lessonMap.get(session.id) : null;
        return {
          ...session,
          class_name: session.class_name, // Already populated by listAllSubstituteSessions
          isSubstitute: true,
          replacedCoachName: replacedCoach?.full_name,
          lesson: lessonSlot
            ? {
              id: lessonSlot.lessonTemplate.id,
              title: formatLessonTitle(lessonSlot),
              block_name: lessonSlot.block.name ?? 'Unknown Block',
              slide_url: lessonSlot.lessonTemplate.slide_url,
              example_url: lessonSlot.lessonTemplate.example_url,
            }
            : null,
        } as ExtendedSession;
      });
    })
  );

  return results.flat();
}

// --- NEW CODER REPORT SYSTEM ---

export type PendingEvaluationLesson = {
  sessionId: string;
  classId: string;
  className: string;
  blockId: string | null;
  blockName: string | null;
  lessonTitle: string;
  sessionDates: string[];
  studentsCount: number;
  missingAttendanceCount: number;
  canEvaluate: boolean;
};

export async function getPendingLessonEvaluationsForCoach(coachId: string, ownClassesRequest?: CoachClassesRequest): Promise<PendingEvaluationLesson[]> {
  const classes = await (ownClassesRequest ?? classesDao.listClassesForCoach(coachId));
  if (classes.length === 0) return [];
  const criteria = await reportsDao.getEvaluationCriteria();
  const results: PendingEvaluationLesson[] = [];

  // 2. For each class, find COMPLETED sessions that belong to the main coach or substitute
  for (const klass of classes) {
    // Only fetch sessions where this coach is the actor or the main coach
    const sessions = await sessionsDao.listSessionsByClass(klass.id);
    const completedSessions = sessions.filter(
      s => s.status === 'COMPLETED' && (klass.coach_id === coachId || s.substitute_coach_id === coachId)
    );

    if (completedSessions.length === 0) continue;

    const lessonMap = await computeLessonSchedule(klass.id, klass.level_id, klass.ekskul_lesson_plan_id);
    const activeEnrollments = (await classesDao.listEnrollmentsByClass(klass.id)).filter(e => e.status === 'ACTIVE');
    const classBlocks = klass.type === 'EKSKUL' ? [] : await classesDao.getClassBlocks(klass.id);
    // Keep recently completed report blocks visible until their report window closes.
    // Otherwise moving to the next block hides unfinished Coach scores before a draft can be generated.
    const evaluableBlockIds = new Set(
      classBlocks
        .filter((block) => isCoachEvaluationBlockActive(block))
        .map((block) => block.block_id),
    );
    const attendanceRecords = await attendanceDao.listAttendanceForSessions(
      completedSessions.map((session) => session.id),
    );
    const attendanceBySession = new Map<string, Set<string>>();
    attendanceRecords.forEach((record) => {
      if (!attendanceBySession.has(record.session_id)) {
        attendanceBySession.set(record.session_id, new Set());
      }
      attendanceBySession.get(record.session_id)!.add(record.coder_id);
    });
    
    // 3. Check which completed sessions already have evaluations
    for (const session of completedSessions) {
      const slot = lessonMap.get(session.id);
      if (!slot) continue;

      // Exclude stale historical and future blocks, but retain a completed block during its report window.
      if (klass.type !== 'EKSKUL' && !evaluableBlockIds.has(slot.block.id)) continue;

      // RULE: Only evaluate a lesson when ALL parts of that lesson are completed.
      // So if a lesson has 3 parts, we only ask for evaluation on Part 3.
      if (slot.partNumber !== slot.totalParts) {
        continue;
      }

      const attendedCoderIds = attendanceBySession.get(session.id) ?? new Set<string>();
      const sessionAttendanceRecords = attendanceRecords.filter((record) => record.session_id === session.id);
      const relevantEnrollments = filterEvaluationEnrollmentsForSession(
        activeEnrollments,
        session.date_time,
        sessionAttendanceRecords,
      );

      if (relevantEnrollments.length === 0) continue;
      const missingAttendanceCount = relevantEnrollments.filter(
        (enrollment) => !attendedCoderIds.has(enrollment.coder_id),
      ).length;

      const evaluations = await reportsDao.getLessonEvaluationsBySession(session.id);
      const scores = new Set(evaluations.map(({ coder_id, criteria_id }) => `${coder_id}:${criteria_id}`));
      const allEvaluated = criteria.length > 0 && relevantEnrollments.every(({ coder_id }) =>
        criteria.every(({ id }) => scores.has(`${coder_id}:${id}`)),
      );
      if (allEvaluated && missingAttendanceCount === 0) continue;


      // Find all session dates that made up this lesson
      const lessonGlobalIndexStart = slot.globalIndex - slot.totalParts + 1;
      const lessonGlobalIndexEnd = slot.globalIndex;
      
      const relatedSessions = completedSessions.filter(s => {
          const sSlot = lessonMap.get(s.id);
          return sSlot && sSlot.globalIndex >= lessonGlobalIndexStart && sSlot.globalIndex <= lessonGlobalIndexEnd;
      });
      
      // Sort chronologically
      const sessionDates = relatedSessions.map(s => s.date_time).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

      results.push({
        sessionId: session.id,
        classId: klass.id,
        className: klass.name,
        blockId: klass.type === 'EKSKUL' ? null : slot.block.id,
        blockName: slot.block.name ?? 'Unknown Block',
        lessonTitle: slot.lessonTemplate.title, // Use raw title without (Part X) suffix since it applies to the whole lesson
        sessionDates: sessionDates,
        studentsCount: relevantEnrollments.length,
        missingAttendanceCount,
        canEvaluate: missingAttendanceCount === 0,
      });
    }
  }

  // Sort by the last session date ascending (oldest pending first)
  return results.sort((a, b) => {
    const aLast = a.sessionDates[a.sessionDates.length - 1];
    const bLast = b.sessionDates[b.sessionDates.length - 1];
    return new Date(aLast).getTime() - new Date(bLast).getTime();
  });
}

export type DraftReportInfo = {
  reportId: string;
  coderId: string;
  coderName: string;
  classId: string;
  className: string;
  blockId: string | null;
  blockName: string;
  reportPeriodType: 'BLOCK' | 'EKSKUL_MIDTERM';
  createdAt: string;
  averageScore?: number;
};

export async function getDraftReportsForCoach(coachId: string, ownClassesRequest?: CoachClassesRequest): Promise<DraftReportInfo[]> {
  const classes = await (ownClassesRequest ?? classesDao.listClassesForCoach(coachId));
  if (classes.length === 0) return [];
  
  const classIds = classes.map(c => c.id);
  
  // Directly query block_reports filtering by class ids and DRAFT status
  const supabase = (await import('@/lib/supabaseServer')).getSupabaseAdmin();
  const { data, error } = await supabase
    .from('block_reports')
    .select(`
      id,
      coder_id,
      class_id,
      block_id,
      report_period_type,
      created_at,
      average_score,
      classes:class_id(name, type),
      users:coder_id(full_name),
      blocks:block_id(name)
    `)
    .eq('status', 'DRAFT')
    .in('class_id', classIds)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Failed to fetch draft reports for coach', error);
    return [];
  }

  const { data: classBlocks, error: classBlocksError } = await supabase
    .from('class_blocks')
    .select('class_id, block_id, pitching_day_date')
    .in('class_id', classIds);

  if (classBlocksError) {
    console.error('Failed to fetch class blocks for draft report windows', classBlocksError);
  }
  const classBlockLookupFailed = Boolean(classBlocksError);

  const classBlockByKey = new Map(
    (classBlocks ?? []).map((classBlock) => [
      `${classBlock.class_id}:${classBlock.block_id}`,
      classBlock,
    ]),
  );

  const now = new Date();

  return (data || []).filter((row) => {
    const klass = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    if (klass?.type === 'EKSKUL') return true;
    if (classBlockLookupFailed) return true;
    const classBlock = classBlockByKey.get(`${row.class_id}:${row.block_id}`);
    return isRegularReportWindowActive(classBlock, now);
  }).map((row) => {
    const coder = Array.isArray(row.users) ? row.users[0] : row.users;
    const klass = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    const block = Array.isArray(row.blocks) ? row.blocks[0] : row.blocks;

    return {
      reportId: row.id,
      coderId: row.coder_id,
      coderName: coder?.full_name ?? 'Coder',
      classId: row.class_id,
      className: klass?.name ?? 'Class',
      blockId: row.block_id,
      blockName: row.report_period_type === 'EKSKUL_MIDTERM' ? 'Rapor Tengah Semester' : block?.name ?? 'Block',
      reportPeriodType: row.report_period_type === 'EKSKUL_MIDTERM' ? 'EKSKUL_MIDTERM' : 'BLOCK',
      createdAt: row.created_at,
      averageScore: row.average_score ? Number(row.average_score) : undefined,
    };
  });
}
