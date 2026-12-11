"use server";

import { getSupabaseAdmin } from '@/lib/supabaseServer';
import type { Json, TablesInsert, TablesRow, TablesUpdate } from '@/types/supabase';

import { listCompletedExtraAttendance } from './extraClassDao';

export type MakeUpTaskRecord = TablesRow<'make_up_tasks'>;
export type CoderMakeUpTask = MakeUpTaskRecord & { completedViaExtraClass: boolean };

async function loadExtraClassCompletions(tasks: { attendance_id: string }[]) {
  return listCompletedExtraAttendance(tasks.map((task) => task.attendance_id), { throwOnError: true });
}

export async function isMakeUpTaskCompletedViaExtraClass(attendanceId: string): Promise<boolean> {
  const completed = await listCompletedExtraAttendance([attendanceId], { throwOnError: true });
  return completed.has(attendanceId);
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export async function getMakeUpTaskById(id: string): Promise<MakeUpTaskRecord | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('make_up_tasks').select('*').eq('id', id).maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch make-up task: ${error.message}`);
  }

  return data;
}

export async function listMakeUpTasksByCoder(coderId: string): Promise<CoderMakeUpTask[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('make_up_tasks')
    .select('*')
    .eq('coder_id', coderId)
    .order('due_date', { ascending: true });

  if (error) {
    throw new Error(`Failed to list make-up tasks: ${error.message}`);
  }

  const tasks = data ?? [];
  const completed = await loadExtraClassCompletions(tasks);
  return tasks.map((task) => ({ ...task, completedViaExtraClass: completed.has(task.attendance_id) }));
}

export type UpdateMakeUpSubmissionInput = {
  taskId: string;
  submissionFiles: Json;
  submittedAtIso: string;
};

export async function submitMakeUpTask({ taskId, submissionFiles, submittedAtIso }: UpdateMakeUpSubmissionInput): Promise<void> {
  const supabase = getSupabaseAdmin();
  const payload: TablesUpdate<'make_up_tasks'> = {
    submission_files: submissionFiles,
    submitted_at: submittedAtIso,
    status: 'SUBMITTED',
  };

  const { error } = await supabase.from('make_up_tasks').update(payload).eq('id', taskId);

  if (error) {
    throw new Error(`Failed to submit make-up task: ${error.message}`);
  }
}

export type ReviewMakeUpInput = {
  taskId: string;
  reviewedByCoachId: string;
  feedback?: string | null;
  status: MakeUpTaskRecord['status'];
};

export async function reviewMakeUpTask({ taskId, reviewedByCoachId, feedback, status }: ReviewMakeUpInput): Promise<void> {
  const supabase = getSupabaseAdmin();
  const payload: TablesUpdate<'make_up_tasks'> = {
    reviewed_by_coach_id: reviewedByCoachId,
    reviewed_at: new Date().toISOString(),
    feedback: feedback ?? null,
    status,
  };

  const { error } = await supabase.from('make_up_tasks').update(payload).eq('id', taskId);

  if (error) {
    throw new Error(`Failed to review make-up task: ${error.message}`);
  }
}

export async function createMakeUpTask(input: TablesInsert<'make_up_tasks'>): Promise<MakeUpTaskRecord> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('make_up_tasks').insert(input).select('*').single();

  if (error) {
    throw new Error(`Failed to create make-up task: ${error.message}`);
  }

  return data;
}

export async function findPendingMakeUpTasksInWindow(startIso: string, endIso: string): Promise<MakeUpTaskRecord[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('make_up_tasks')
    .select('*')
    .eq('status', 'PENDING_UPLOAD')
    .gte('due_date', startIso)
    .lte('due_date', endIso);

  if (error) {
    throw new Error(`Failed to fetch make-up tasks for reminder: ${error.message}`);
  }

  const tasks = data ?? [];
  const completed = await loadExtraClassCompletions(tasks);
  return tasks.filter((task) => !completed.has(task.attendance_id));
}

export type CoachMakeUpTask = MakeUpTaskRecord & {
  session?: { id: string; class_id: string; date_time: string } | null;
  class?: { id: string; name: string } | null;
  coder?: { id: string; full_name: string } | null;
};

type MakeUpTaskWithRelations = MakeUpTaskRecord & {
  session?: { id: string; class_id: string; date_time: string } | null;
  coder?: { id: string; full_name: string } | null;
};

export async function listTasksForCoach(coachId: string): Promise<CoachMakeUpTask[]> {
  const supabase = getSupabaseAdmin();

  // First, get all classes where this coach is assigned
  const { data: coachClasses, error: classError } = await supabase
    .from('classes')
    .select('id')
    .eq('coach_id', coachId);

  if (classError) {
    throw new Error(`Failed to fetch coach classes: ${classError.message}`);
  }

  const classIds = (coachClasses ?? []).map((c) => c.id);

  if (classIds.length === 0) {
    return [];
  }

  // Then get sessions for those classes
  const { data: sessions, error: sessionError } = await supabase
    .from('sessions')
    .select('id, class_id, date_time')
    .in('class_id', classIds);

  if (sessionError) {
    throw new Error(`Failed to fetch sessions: ${sessionError.message}`);
  }

  const sessionIds = (sessions ?? []).map((s) => s.id);

  if (sessionIds.length === 0) {
    return [];
  }

  const taskRows: MakeUpTaskWithRelations[] = [];
  for (const sessionIdBatch of chunkArray(sessionIds, 80)) {
    const { data, error } = await supabase
      .from('make_up_tasks')
      .select(
        `
          *,
          session:sessions(id, class_id, date_time),
          coder:users!make_up_tasks_coder_id_fkey(id, full_name)
        `,
      )
      .in('session_id', sessionIdBatch)
      .in('status', ['PENDING_UPLOAD', 'SUBMITTED'])
      .order('due_date', { ascending: true });

    if (error) {
      throw new Error(`Failed to fetch coach make-up tasks: ${error.message}`);
    }

    taskRows.push(...((data ?? []) as MakeUpTaskWithRelations[]));
  }

  const completed = await loadExtraClassCompletions(taskRows);
  const openTasks = taskRows.filter((task) => !completed.has(task.attendance_id));
  if (openTasks.length === 0) return [];

  // Map class information from our earlier query
  const classMap = new Map<string, { id: string; name: string }>();
  const { data: classDetails } = await supabase
    .from('classes')
    .select('id, name')
    .in('id', classIds);

  (classDetails ?? []).forEach((c) => {
    classMap.set(c.id, { id: c.id, name: c.name });
  });

  return openTasks.map((task) => ({
    ...task,
    class: task.session?.class_id ? classMap.get(task.session.class_id) ?? null : null,
  })) as CoachMakeUpTask[];
}
