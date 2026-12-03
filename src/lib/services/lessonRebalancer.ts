import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { buildClassLessonOrderIndex, buildClassLessonTitle } from '@/lib/dao/classLessonsDao';
import { hasLessonStarted, usesArchivedLessonPlan, type LessonSessionSnapshot } from '@/lib/lessonTemplateSyncPolicy';
import { compareClassBlocksInLessonOrder } from '@/lib/services/lessonBlockOrder';
import type { TablesRow, TablesUpdate } from '@/types/supabase';

/**
 * Re-assigns future lessons for an existing class. The initial full-history
 * path is retained for newly instantiated classes without any links.
 */
export async function reassignLessonsToSessions(classId: string): Promise<void> {
    const supabase = getSupabaseAdmin();

    // Existing classes keep completed and past links; only a newly instantiated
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
        await autoAssignLessonsForClass(classId, { mode: 'rebuild_future' });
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

    const lessonIds = sortedLessons.map((l) => l.id);

    // 3. STEP 1: Clear ALL session_id assignments first to avoid UNIQUE constraint conflicts
    // This prevents the issue where two lessons transiently point to the same session during a swap.
    const { error: clearError } = await supabase
        .from('class_lessons')
        .update({ session_id: null, unlock_at: null })
        .in('id', lessonIds);

    if (clearError) {
        console.error("[Rebalancer] Failed to clear session assignments", clearError);
        return;
    }

    // 4. STEP 2: Re-assign lessons to valid sessions sequentially
    // We do this sequentially (not Promise.all) to ensure no constraint collisions.
    console.log(`[Rebalancer] Assigning ${sortedLessons.length} lessons to ${validSessions.length} valid sessions for class ${classId}`);

    for (let i = 0; i < sortedLessons.length; i++) {
        const lesson = sortedLessons[i];
        const session = validSessions[i] ?? null;

        const { error: updateError } = await supabase
            .from('class_lessons')
            .update({
                session_id: session ? session.id : null,
                unlock_at: session ? session.date_time : null,
            })
            .eq('id', lesson.id);

        if (updateError) {
            console.error(`[Rebalancer] Failed to update lesson ${lesson.id}:`, updateError);
        }
    }

    console.log(`[Rebalancer] Done rebalancing class ${classId}`);
}


/**
 * Syncs the structure of class_lessons (Part 1, Part 2...) with the current lesson_templates.
 * If a template says "Duration: 2", this ensures there are 2 class_lessons linked to it.
 * WARNING: This might delete class_lessons if duration was reduced.
 */
async function syncClassLessonsStructure(classId: string, blockTemplateId: string): Promise<boolean> {
    let needsReflow = false;
    const supabase = getSupabaseAdmin();

    // 1. Fetch all blocks for the class
    const { data: blocks } = await supabase
        .from('class_blocks')
        .select('id, block_id, status')
        .eq('class_id', classId)
        .eq('block_id', blockTemplateId)
        .in('status', ['CURRENT', 'UPCOMING']);

    if (!blocks) return false;

    for (const block of blocks) {
        if (!block.block_id) continue;

        // 2. Fetch templates for this block
        const { data: templates } = await supabase
            .from('lesson_templates')
            .select('*')
            .eq('block_id', block.block_id)
            .eq('is_archived', false)
            .order('order_index');

        if (!templates) continue;

        // 3. Fetch existing class_lessons for this block
        const { data: existingLessons, error: existingError } = await supabase
            .from('class_lessons')
            .select('*, lesson_templates(is_archived)')
            .eq('class_block_id', block.id);

        if (existingError) {
            throw new Error(`Failed to inspect class lesson plan: ${existingError.message}`);
        }
        // The plan already chosen for this class is complete. Shared edits must
        // not append current curriculum lessons to the class's pinned version.
        if (usesArchivedLessonPlan(existingLessons ?? [])) continue;

        const existingMap = new Map<string, TablesRow<'class_lessons'>[]>(); // template_id -> list of lessons
        existingLessons?.forEach(l => {
            if (!l.lesson_template_id) return;
            if (!existingMap.has(l.lesson_template_id)) existingMap.set(l.lesson_template_id, []);
            existingMap.get(l.lesson_template_id)?.push(l);
        });

        const sessionIds = (existingLessons ?? [])
            .map((lesson) => lesson.session_id)
            .filter((sessionId): sessionId is string => Boolean(sessionId));
        const sessionsById = new Map<string, LessonSessionSnapshot>();

        if (sessionIds.length > 0) {
            const { data: linkedSessions, error: sessionError } = await supabase
                .from('sessions')
                .select('id, date_time, status')
                .in('id', sessionIds);

            if (sessionError) {
                throw new Error(`Failed to inspect lesson session history: ${sessionError.message}`);
            }

            for (const session of linkedSessions ?? []) {
                sessionsById.set(session.id, session as LessonSessionSnapshot);
            }
        }

        // A class keeps the complete plan once any session in this block starts.
        if (hasLessonStarted(existingLessons ?? [], sessionsById)) continue;

        // 4. Compare and Fix
        for (const template of templates) {
            const templateCount = Math.max(1, template.estimated_meeting_count || 1);
            const currentLessons = (existingMap.get(template.id) || []).slice().sort((a, b) => a.order_index - b.order_index);

            const extensionCount = currentLessons.filter((lesson) => lesson.is_extended === true).length;
            const targetCount = templateCount + extensionCount;
            let activeLessons = currentLessons;

            // A. Expand if needed
            if (currentLessons.length < targetCount) {
                const needed = targetCount - currentLessons.length;
                const newPayloads = [];
                for (let i = 0; i < needed; i++) {
                    const partNum = currentLessons.length + i + 1;

                    newPayloads.push({
                        class_block_id: block.id,
                        lesson_template_id: template.id,
                        title: buildClassLessonTitle(template.title, targetCount, partNum),
                        summary: template.summary,
                        order_index: buildClassLessonOrderIndex(template.order_index, partNum),
                        slide_url: template.slide_url,
                        coach_example_url: template.example_url,
                        coach_example_storage_path: template.example_storage_path,
                        // session_id will be filled by rebalancer later
                    });
                }
                if (newPayloads.length > 0) {
                    const { data: inserted, error: insertError } = await supabase
                        .from('class_lessons')
                        .insert(newPayloads)
                        .select('*');
                    if (insertError) {
                        throw new Error(`Failed to expand future lesson parts: ${insertError.message}`);
                    }
                    needsReflow = true;
                    activeLessons = [...currentLessons, ...(inserted ?? [])]
                        .sort((a, b) => a.order_index - b.order_index);
                }
            }

            // B. Shrink template-owned parts if needed, but never delete class-scoped extensions.
            if (currentLessons.length > targetCount) {
                const templateOwnedLessons = currentLessons.filter((lesson) => lesson.is_extended !== true);
                const toDelete = templateOwnedLessons.slice(templateCount);
                const idsToDelete = toDelete.map(l => l.id);

                if (idsToDelete.length > 0) {
                    const { error } = await supabase.from('class_lessons').delete().in('id', idsToDelete);
                    if (error) throw new Error(`Failed to remove future lesson parts: ${error.message}`);
                    needsReflow = true;
                }

                const deleted = new Set(idsToDelete);
                activeLessons = currentLessons.filter((lesson) => !deleted.has(lesson.id));
            }

            // C. Rename params if duration changed from 1 to >1
            if (activeLessons.length >= 1 && targetCount > 1) {
                const first = activeLessons[0];
                if (!first.title.includes('(Part 1)')) {
                    await supabase.from('class_lessons')
                        .update({ title: buildClassLessonTitle(template.title, targetCount, 1) })
                        .eq('id', first.id);
                }
            }

            // D. Sync metadata only while this lesson has not started.
            for (let i = 0; i < activeLessons.length; i++) {
                const lesson = activeLessons[i];
                const partNum = i + 1;
                const expectedOrder = buildClassLessonOrderIndex(template.order_index, partNum);

                const updates: TablesUpdate<'class_lessons'> = {};
                // Check and update fields
                if (lesson.order_index !== expectedOrder) {
                    updates.order_index = expectedOrder;
                    needsReflow = true;
                }
                if (lesson.summary !== template.summary) updates.summary = template.summary;
                if (lesson.make_up_instructions !== template.make_up_instructions) updates.make_up_instructions = template.make_up_instructions;
                if (lesson.slide_url !== template.slide_url) updates.slide_url = template.slide_url;
                if (lesson.coach_example_url !== template.example_url) updates.coach_example_url = template.example_url;
                if (lesson.coach_example_storage_path !== template.example_storage_path) updates.coach_example_storage_path = template.example_storage_path;

                const expectedTitle = buildClassLessonTitle(template.title, targetCount, partNum);

                if (lesson.title !== expectedTitle) updates.title = expectedTitle;

                if (Object.keys(updates).length > 0) {
                    await supabase.from('class_lessons').update(updates).eq('id', lesson.id);
                }
            }
        }

        // Archived lesson history is intentionally retained. Future copies are removed
        // by archiveLessonSafely, which checks sessions and make-up references first.
    }
    return needsReflow;
}

/**
 * Propagates curriculum changes only to lessons that have not started.
 * Call this when a Lesson Template is created, updated, or deleted.
 */
export async function syncClassesForBlockTemplate(blockTemplateId: string): Promise<void> {
    const supabase = getSupabaseAdmin();

    // Find all class_blocks linked to this template
    const { data: classBlocks } = await supabase
        .from('class_blocks')
        .select('class_id, status')
        .eq('block_id', blockTemplateId)
        .in('status', ['CURRENT', 'UPCOMING']); // Only sync active/future blocks

    if (!classBlocks || classBlocks.length === 0) return;

    // Deduplicate class IDs
    const classIds = Array.from(new Set(classBlocks.map(cb => cb.class_id)));

    // Sync each class (Promise.all might be heavy, iterate for safety)
    for (const classId of classIds) {
        if (!await syncClassLessonsStructure(classId, blockTemplateId)) continue;
        const { autoAssignLessonsForClass } = await import('@/lib/services/lessonAutoAssign');
        await autoAssignLessonsForClass(classId, { mode: 'rebuild_future' });
    }
}
