// Lesson Scheduler Service - Computes lesson assignments dynamically

import { blocksDao, lessonTemplatesDao, sessionsDao } from '@/lib/dao';
import { splitEkskulLessonMakeUp } from '@/lib/ekskulMakeUpInstructions';
import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import type { SessionRecord } from '@/lib/dao/sessionsDao';
import type { BlockRecord } from '@/lib/dao/blocksDao';
import { resolveLessonPartNumber } from './lessonPartNumber';
import { resolveCoachClassLessonContent, type ClassLessonContent } from './coachLessonContent';
import { lessonAt, lessonVersionCutoff, loadLessonVersions, resolveWeeklyLessonVersion } from './lessonVersions';
import { compareClassBlocksInLessonOrder } from './lessonBlockOrder';
import { mapSlotsBetweenAssignedSessions } from './lessonAssignmentWindow';

export type LessonSlot = {
    lessonTemplate: LessonTemplateRecord;
    block: BlockRecord;
    partNumber: number;      // 1 for first part, 2 for second part, etc.
    totalParts: number;      // Total parts for this lesson (based on duration)
    globalIndex: number;     // Position in the full curriculum cycle
    isEkskulFinalSlot?: boolean;
    explicitSessionId?: string | null; // Explicit session mapping from class_lessons override
    classLessonId?: string;  // ID from class_lessons to allow reverse mapping
};

export type SessionLessonMapping = {
    session: SessionRecord;
    lesson: LessonSlot | null;  // null if session is cancelled
};

/**
 * Builds an expanded list of lesson slots based on curriculum.
 * Each lesson template is expanded based on its estimated_meeting_count value.
 * estimated_meeting_count = 1 → 1 slot
 * estimated_meeting_count = 2 → 2 slots (Part 1, Part 2)
 * etc.
 */
async function buildLessonSlots(levelId: string): Promise<LessonSlot[]> {
    const blocks = await blocksDao.listBlocksByLevel(levelId);
    if (blocks.length === 0) return [];

    const slots: LessonSlot[] = [];
    let globalIndex = 0;

    for (const block of blocks) {
        const lessons = await lessonTemplatesDao.listLessonsByBlock(block.id);

        for (const lesson of lessons) {
            const totalParts = Math.max(1, lesson.estimated_meeting_count ?? 1);

            for (let part = 1; part <= totalParts; part++) {
                slots.push({
                    lessonTemplate: lesson,
                    block,
                    partNumber: part,
                    totalParts,
                    globalIndex,
                });
                globalIndex++;
            }
        }
    }

    return slots;
}


// Import classesDao to fetch class blocks
import { classesDao } from '@/lib/dao';

/**
 * Computes which lesson should be shown for each session.
 * 
 * UPDATED: Now reads from class_lessons (which may be filtered based on starting lesson)
 * instead of building from lesson_templates directly.
 * 
 * @param classId - The class to compute schedule for
 * @param levelId - The curriculum level
 * @param ekskulLessonPlanId - Optional Ekskul Lesson Plan ID
 * @returns Map of session ID to lesson slot
 */
export async function computeLessonSchedule(
    classId: string,
    levelId: string | null,
    ekskulLessonPlanId?: string | null,
): Promise<Map<string, LessonSlot>> {
    if (!levelId && !ekskulLessonPlanId) return new Map();

    const [sessions, classBlocks, allBlocksForLevel] = await Promise.all([
        sessionsDao.listSessionsByClass(classId),
        classesDao.getClassBlocks(classId),
        levelId ? blocksDao.listBlocksByLevel(levelId) : Promise.resolve([]),
    ]);

    const now = Date.now();

    // Ekskul slots follow the class plan, with teaching material read as of each meeting.
    if (ekskulLessonPlanId) {
        const lessonSlots = await buildEkskulSlots(ekskulLessonPlanId);
        if (lessonSlots.length === 0) return new Map();

        const activeSessions = sessions
            .filter(s => s.status !== 'CANCELLED')
            .sort((a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());

        const historicalIds = activeSessions.flatMap((session, index) =>
            lessonVersionCutoff(session, now) < Infinity && lessonSlots[index]
                ? [lessonSlots[index].lessonTemplate.id] : []);
        const history = await loadLessonVersions('ekskul_lessons', historicalIds);
        const result = new Map<string, LessonSlot>();
        activeSessions.forEach((session, index) => {
            const slot = lessonSlots[index];
            if (slot) {
                const lesson = slot.lessonTemplate;
                const versions = history.get(lesson.id) ?? [];
                const cutoff = lessonVersionCutoff(session, now);
                const saved = lessonAt({ title: lesson.title, summary: lesson.summary,
                    make_up_instructions: lesson.make_up_instructions, slide_url: lesson.slide_url,
                    example_url: lesson.example_url }, versions, cutoff);
                const parts = splitEkskulLessonMakeUp(saved.summary, saved.make_up_instructions);
                result.set(session.id, { ...slot, lessonTemplate: {
                    ...lesson,
                    title: saved.title,
                    summary: parts.summary,
                    make_up_instructions: parts.makeUpInstructions,
                    slide_url: saved.slide_url,
                    example_url: saved.example_url,
                } });
            }
        });
        return result;
    }

    // For WEEKLY classes: Build slots from class_lessons (respects filtered lessons)
    let orderedSlots: LessonSlot[] = [];
    let hasStoredClassPlan = false;
    const savedLessons = new Map<string, { template: LessonTemplateRecord; snapshot: ClassLessonContent }>();

    if (classBlocks.length > 0) {
        // Use the same class-block sequence as the assignment writer. Runtime
        // date ranges can overlap after manual edits or old assignments.
        const sortedBlocks = [...classBlocks].sort(compareClassBlocksInLessonOrder);

        // Build slots from class_lessons for each block
        const supabase = getSupabaseAdmin();
        let globalIndex = 0;

        // Batch fetch all class_lessons for all blocks of this class at once
        const classBlockIds = sortedBlocks.map(b => b.id);
        const { data: allClassLessons, error } = await supabase
            .from('class_lessons')
            .select('*, lesson_templates(*)')
            .in('class_block_id', classBlockIds)
            .order('order_index', { ascending: true });
        if (error) throw new Error(`Failed to read class lesson plan: ${error.message}`);
        hasStoredClassPlan = Boolean(allClassLessons?.length);

        for (const classBlock of sortedBlocks) {
            if (!classBlock.block_id) continue;

            // Get the block info from our pre-fetched list to avoid N+1 queries causing 502s
            const block = allBlocksForLevel.find(b => b.id === classBlock.block_id);
            if (!block) continue;

            // Filter class_lessons for this specific class_block from our bulk fetch
            const classLessons = allClassLessons?.filter(cl => cl.class_block_id === classBlock.id) || [];

            if (!classLessons || classLessons.length === 0) continue;

            // Group by lesson_template_id to calculate total parts per lesson
            const lessonGroups = new Map<string, Array<(typeof classLessons)[number]>>();
            for (const cl of classLessons) {
                const templateId = cl.lesson_template_id;
                if (!templateId) continue;  // Skip if no template_id
                if (!lessonGroups.has(templateId)) {
                    lessonGroups.set(templateId, []);
                }
                lessonGroups.get(templateId)!.push(cl);
            }

            for (const cl of classLessons) {
                const lessonTemplate = cl.lesson_templates as unknown as LessonTemplateRecord | null;
                if (!lessonTemplate) continue;

                const resolvedLessonTemplate = resolveCoachClassLessonContent(lessonTemplate, cl);
                savedLessons.set(cl.id, { template: lessonTemplate, snapshot: cl });

                const templateId = cl.lesson_template_id;
                if (!templateId) continue;

                // Calculate total parts for this lesson
                const totalParts = lessonGroups.get(templateId)?.length || 1;

                const group = lessonGroups.get(templateId) || [];
                const positionInGroup = group.findIndex((g) => g.id === cl.id);
                const partNumber = resolveLessonPartNumber(cl.title, totalParts, positionInGroup);

                orderedSlots.push({
                    lessonTemplate: resolvedLessonTemplate,
                    block,
                    partNumber,
                    totalParts,
                    globalIndex,
                    explicitSessionId: cl.session_id,
                    classLessonId: cl.id,
                });
                globalIndex++;
            }
        }
    }

    // Only older classes without snapshots may derive their plan from the catalog.
    if (!hasStoredClassPlan && levelId) {
        orderedSlots = await buildLessonSlots(levelId);
    }

    if (orderedSlots.length === 0) return new Map();

    // Only consider active (non-cancelled) sessions, sorted by date
    const activeSessions = sessions
        .filter(s => s.status !== 'CANCELLED')
        .sort((a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());

    const schedule = mapSlotsBetweenAssignedSessions(activeSessions, orderedSlots);
    const mapped = activeSessions.flatMap(session => {
        const slot = schedule.get(session.id);
        return slot ? [{ session, slot }] : [];
    });
    const [catalog, copies] = await Promise.all([
        loadLessonVersions('lesson_templates', mapped.map(({ slot }) => slot.lessonTemplate.id)),
        loadLessonVersions('class_lessons', mapped.flatMap(({ slot }) => slot.classLessonId ? [slot.classLessonId] : [])),
    ]);
    for (const { session, slot } of mapped) {
        const cutoff = lessonVersionCutoff(session, now);
        const history = catalog.get(slot.lessonTemplate.id) ?? [];
        const snapshot = slot.classLessonId ? savedLessons.get(slot.classLessonId) : null;
        const lessonTemplate = snapshot
            ? resolveWeeklyLessonVersion(snapshot.template, snapshot.snapshot, history, copies.get(slot.classLessonId!) ?? [], cutoff)
            : lessonAt(slot.lessonTemplate, history, cutoff);
        schedule.set(session.id, { ...slot, lessonTemplate });
    }
    return schedule;
}

import { getSupabaseAdmin } from '@/lib/supabaseServer';

async function buildEkskulSlots(planId: string): Promise<LessonSlot[]> {
    const supabase = getSupabaseAdmin();
    const { data: lessons, error } = await supabase
        .from('ekskul_lessons')
        .select('*')
        .eq('plan_id', planId)
        .order('order_index', { ascending: true });

    if (error) throw new Error('Gagal membaca materi Ekskul.');
    if (!lessons || lessons.length === 0) return [];

    const slots: LessonSlot[] = [];
    let globalIndex = 0;

    // Create a dummy block for Ekskul lessons
    const dummyBlock: BlockRecord = {
        id: 'ekskul-block',
        level_id: 'ekskul',
        name: 'Ekskul',
        summary: null,
        order_index: 0,
        estimated_sessions: 0,
        is_published: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    };

    for (const lesson of lessons) {
        const lessonParts = splitEkskulLessonMakeUp(lesson.summary, lesson.make_up_instructions);
        const totalParts = Math.max(1, lesson.estimated_meetings || 1);

        // Map EkskulLesson to LessonTemplateRecord shape
        const lessonTemplate: LessonTemplateRecord = {
            id: lesson.id,
            block_id: 'ekskul-block',
            title: lesson.title,
            summary: lessonParts.summary,
            slide_url: lesson.slide_url,
            example_url: lesson.example_url,
            estimated_meeting_count: lesson.estimated_meetings,
            order_index: lesson.order_index,
            created_at: lesson.created_at,
            updated_at: new Date().toISOString(), // Default if missing
            example_storage_path: null,
            make_up_instructions: lessonParts.makeUpInstructions,
            is_archived: false,
            archived_at: null,
        };

        for (let part = 1; part <= totalParts; part++) {
            slots.push({
                lessonTemplate,
                block: dummyBlock,
                partNumber: part,
                totalParts,
                globalIndex,
            });
            globalIndex++;
        }
    }

    slots[slots.length - 1].isEkskulFinalSlot = true;
    return slots;
}


/**
 * Gets the full schedule with both active and cancelled sessions.
 * Useful for displaying in UI where you need to show all sessions.
 */
export async function getFullSessionSchedule(
    classId: string,
    levelId: string | null,
): Promise<SessionLessonMapping[]> {
    if (!levelId) {
        const sessions = await sessionsDao.listSessionsByClass(classId);
        return sessions.map(session => ({ session, lesson: null }));
    }

    const [sessions, lessonMap] = await Promise.all([
        sessionsDao.listSessionsByClass(classId),
        computeLessonSchedule(classId, levelId),
    ]);

    const sortedSessions = [...sessions].sort(
        (a, b) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime()
    );

    return sortedSessions.map(session => ({
        session,
        lesson: session.status === 'CANCELLED' ? null : lessonMap.get(session.id) ?? null,
    }));
}

/**
 * Helper to format lesson title with part number if needed.
 */
export function formatLessonTitle(slot: LessonSlot): string {
    if (slot.totalParts > 1) {
        return `${slot.lessonTemplate.title} (Part ${slot.partNumber})`;
    }
    return slot.lessonTemplate.title;
}

/**
 * Gets lesson slots (curriculum structure) for a level.
 * Useful for displaying total lessons count, etc.
 */
export async function getLessonSlotsForLevel(levelId: string): Promise<LessonSlot[]> {
    return buildLessonSlots(levelId);
}
