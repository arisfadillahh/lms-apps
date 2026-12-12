import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { buildClassLessonOrderIndex, buildClassLessonTitle, createClassLessons } from '@/lib/dao/classLessonsDao';
import { compareClassBlocksInLessonOrder } from '@/lib/services/lessonBlockOrder';

/**
 * Fills missing lessons without moving dated assignments. The initial full-history
 * path is retained for newly instantiated classes without any links.
 */
export async function reassignLessonsToSessions(classId: string): Promise<void> {
    const supabase = getSupabaseAdmin();

    // Existing classes keep all assigned links; only a newly instantiated
    // class with no links needs the initial full-history assignment below.
    const { data: lessons, error: lessonError } = await supabase
        .from('class_lessons')
        .select(`
            id, 
            order_index,
            session_id,
            class_blocks!inner (
                id,
                class_id,
                start_date,
                created_at,
                blocks(order_index)
            )
        `)
        .eq('class_blocks.class_id', classId);

    if (lessonError || !lessons) {
        console.error("[Rebalancer] Failed to fetch lessons for rebalance", lessonError);
        return;
    }

    if (lessons.length === 0) {
        console.log(`[Rebalancer] No lessons found for class ${classId}, skipping.`);
        return;
    }

    if (lessons.some((lesson) => lesson.session_id)) {
        const { autoAssignLessonsForClass } = await import('@/lib/services/lessonAutoAssign');
        await autoAssignLessonsForClass(classId, { mode: 'preserve' });
        return;
    }

    // A new class has no assignment history. Fill all sessions in block and
    // lesson order, including backdated sessions created by classAutoPlanner.
    const sortedLessons = lessons.sort((a, b) => {
        const blockDiff = compareClassBlocksInLessonOrder(
            { ...a.class_blocks, block_order_index: a.class_blocks?.blocks?.order_index },
            { ...b.class_blocks, block_order_index: b.class_blocks?.blocks?.order_index },
        );
        if (blockDiff !== 0) return blockDiff;
        if (a.order_index !== b.order_index) {
            return a.order_index - b.order_index;
        }
        return a.id.localeCompare(b.id);
    });

    // 2. Get ALL Valid Sessions (non-cancelled), ordered chronologically
    const { data: validSessions, error: sessionError } = await supabase
        .from('sessions')
        .select('id, date_time')
        .eq('class_id', classId)
        .neq('status', 'CANCELLED')
        .order('date_time', { ascending: true });

    if (sessionError || !validSessions) {
        console.error("[Rebalancer] Failed to fetch sessions for rebalance", sessionError);
        return;
    }

    // Another writer may have assigned a lesson after our initial read.
    for (let i = 0; i < Math.min(sortedLessons.length, validSessions.length); i++) {
        const lesson = sortedLessons[i];
        const session = validSessions[i] ?? null;

        const { error: updateError } = await supabase
            .from('class_lessons')
            .update({
                session_id: session ? session.id : null,
                unlock_at: session ? session.date_time : null,
            })
            .eq('id', lesson.id).is('session_id', null);

        if (updateError) {
            console.error(`[Rebalancer] Failed to update lesson ${lesson.id}:`, updateError);
        }
    }

    console.log(`[Rebalancer] Done rebalancing class ${classId}`);
}


/**
 * Populate empty blocks when curriculum material becomes available. Once a
 * class has lesson rows, those rows are its plan, even before the first session.
 */
export async function syncClassesForBlockTemplate(blockTemplateId: string): Promise<void> {
    const supabase = getSupabaseAdmin();
    const { data: classBlocks, error } = await supabase
        .from('class_blocks')
        .select('id, class_id, class_lessons(id)')
        .eq('block_id', blockTemplateId)
        .in('status', ['CURRENT', 'UPCOMING'])
        .limit(1, { referencedTable: 'class_lessons' });

    if (error) throw new Error(`Failed to inspect class lesson plans: ${error.message}`);

    const emptyBlocks = (classBlocks ?? []).filter(block => block.class_lessons.length === 0);
    if (emptyBlocks.length === 0) return;

    const { listLessonsByBlock } = await import('@/lib/dao/lessonTemplatesDao');
    const templates = await listLessonsByBlock(blockTemplateId);
    if (templates.length === 0) return;

    const classIds = new Set<string>();
    for (const block of emptyBlocks) {
        const lessons = templates.flatMap(template => {
            const count = Math.max(1, template.estimated_meeting_count || 1);
            return Array.from({ length: count }, (_, index) => ({
                class_block_id: block.id,
                lesson_template_id: template.id,
                title: buildClassLessonTitle(template.title, count, index + 1),
                order_index: buildClassLessonOrderIndex(template.order_index, index + 1),
                summary: template.summary,
                make_up_instructions: template.make_up_instructions,
                slide_url: template.slide_url,
                coach_example_url: template.example_url,
                coach_example_storage_path: template.example_storage_path,
            }));
        });

        await createClassLessons(lessons);
        classIds.add(block.class_id);
    }

    const { autoAssignLessonsForClass } = await import('@/lib/services/lessonAutoAssign');
    for (const classId of classIds) {
        await autoAssignLessonsForClass(classId);
    }
}
