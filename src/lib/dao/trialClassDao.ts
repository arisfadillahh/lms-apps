import {
  getTrialAssessmentCutoff,
  hasTrialAssessmentWindowExpired,
  isTrialAssessmentSubmitted,
} from '@/lib/services/trialLifecycle';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import type { Database } from '@/types/supabase';

export type TrialClassSubmission = Database['public']['Tables']['trial_class_submissions']['Row'];
export type TrialClassStatus = TrialClassSubmission['status'];
export type TrialClassSubmissionWithCoach = TrialClassSubmission & {
  coach: { id: string; full_name: string; username: string } | null;
};
export type TrialClassAdminSubmission = TrialClassSubmissionWithCoach & {
  trial_assessments?: {
    status: string;
    invoice?: { status: string } | null;
  } | Array<{
    status: string;
    invoice?: { status: string } | null;
  }> | null;
};

export type CreateTrialClassSubmissionInput = Pick<
  TrialClassSubmission,
  'student_name' | 'student_grade' | 'school_name' | 'domicile' | 'parent_name' | 'phone' | 'email' | 'trial_mode' | 'notes'
>;

export async function createTrialClassSubmission(input: CreateTrialClassSubmissionInput) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('trial_class_submissions').insert(input).select('*').single();

  if (error) {
    throw new Error(`Failed to save trial class submission: ${error.message}`);
  }

  return data;
}

export async function listTrialClassSubmissions(limit = 500): Promise<TrialClassAdminSubmission[]> {
  const now = new Date();
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .select('*, coach:users!trial_class_submissions_coach_id_fkey(id, full_name, username), trial_assessments(status, invoice:invoices!trial_assessments_invoice_id_fkey(status))')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Failed to load trial class submissions: ${error.message}`);
  }

  const trials = (data ?? []) as unknown as TrialClassAdminSubmission[];
  return trials.map((trial) => ({ ...trial, ...getTrialScheduleState(trial, now) }));
}

type TrialClassRowWithAssessment = TrialClassSubmission & Pick<TrialClassAdminSubmission, 'trial_assessments'>;

export function getTrialAssessmentStatus(trial: TrialClassRowWithAssessment): string | undefined {
  const assessment = trial.trial_assessments;
  return (Array.isArray(assessment) ? assessment[0] : assessment)?.status;
}

export function getTrialScheduleState(
  trial: TrialClassRowWithAssessment,
  now = new Date(),
): Pick<TrialClassSubmission, 'status' | 'status_reason'> {
  if (
    trial.status === 'SCHEDULED'
    && hasTrialAssessmentWindowExpired(trial.scheduled_at, now)
    && !isTrialAssessmentSubmitted(getTrialAssessmentStatus(trial))
  ) {
    return {
      status: 'CANCELLED',
      status_reason: 'Otomatis dibatalkan karena belum ada penilaian Coach setelah 7 hari.',
    };
  }
  return { status: trial.status, status_reason: trial.status_reason };
}

export function filterActionableTrialClassRows(
  rows: TrialClassRowWithAssessment[],
  now = new Date(),
): TrialClassSubmission[] {
  return rows.flatMap((trial) => {
    if (
      getTrialScheduleState(trial, now).status !== 'SCHEDULED'
      || !trial.scheduled_at
      || !Number.isFinite(new Date(trial.scheduled_at).getTime())
      || isTrialAssessmentSubmitted(getTrialAssessmentStatus(trial))
    ) {
      return [];
    }

    const { trial_assessments: _assessment, ...submission } = trial;
    return [submission];
  });
}

export async function listActionableTrialClassesForCoach(
  coachId: string,
  now = new Date(),
): Promise<TrialClassSubmission[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .select('*, trial_assessments(status)')
    .eq('coach_id', coachId)
    .eq('status', 'SCHEDULED')
    .gt('scheduled_at', getTrialAssessmentCutoff(now).toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(100);

  if (error) {
    throw new Error(`Failed to load coach trial classes: ${error.message}`);
  }

  return filterActionableTrialClassRows(
    (data ?? []) as unknown as TrialClassRowWithAssessment[],
    now,
  );
}

export async function getTrialClassSubmission(id: string): Promise<TrialClassAdminSubmission | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .select('*, coach:users!trial_class_submissions_coach_id_fkey(id, full_name, username), trial_assessments(status)')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load trial class submission: ${error.message}`);
  }

  return data as unknown as TrialClassAdminSubmission | null;
}

type AssignTrialClassInput = {
  coachId: string;
  scheduledAt: string;
  durationMinutes: number;
  assignedBy: string;
  googleCalendarEventId: string | null;
  googleMeetUrl: string | null;
};

export async function assignTrialClass(
  trial: Pick<TrialClassSubmission, 'id' | 'updated_at'>,
  input: AssignTrialClassInput,
): Promise<TrialClassSubmission | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .update({
      status: 'SCHEDULED',
      coach_id: input.coachId,
      scheduled_at: input.scheduledAt,
      duration_minutes: input.durationMinutes,
      status_reason: null,
      assigned_at: new Date().toISOString(),
      assigned_by: input.assignedBy,
      google_calendar_event_id: input.googleCalendarEventId,
      google_meet_url: input.googleMeetUrl,
    })
    .eq('id', trial.id)
    .eq('updated_at', trial.updated_at)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to assign trial class: ${error.message}`);
  }

  return data;
}

export async function setTrialClassTerminalStatus(
  trial: Pick<TrialClassSubmission, 'id' | 'updated_at'>,
  status: Extract<TrialClassStatus, 'CANCELLED' | 'FAILED'>,
  reason: string,
): Promise<TrialClassSubmission | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .update({
      status,
      status_reason: reason,
      google_calendar_event_id: null,
      google_meet_url: null,
    })
    .eq('id', trial.id)
    .eq('updated_at', trial.updated_at)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to update trial class status: ${error.message}`);
  }

  return data;
}

export async function deleteTrialClassSubmission(id: string): Promise<TrialClassSubmission> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('trial_class_submissions')
    .delete()
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    throw new Error(`Failed to delete trial class submission: ${error.message}`);
  }

  return data;
}
