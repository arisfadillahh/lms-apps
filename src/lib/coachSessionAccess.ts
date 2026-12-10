/** A substitute replaces the primary coach for this meeting; approved leave changes who may manage attendance. */
export function assignedSessionCoachId(
  primaryCoachId: string,
  substituteCoachId: string | null | undefined,
  approvedLeave?: { substitute_coach_id: string | null } | null,
): string | null {
  return substituteCoachId || approvedLeave?.substitute_coach_id || (approvedLeave ? null : primaryCoachId);
}

/** The class owner may review a covered meeting while the assigned coach manages attendance. */
export function canViewSessionAsCoach(viewerId: string, primaryCoachId: string, assignedCoachId: string | null): boolean {
  return viewerId === primaryCoachId || viewerId === assignedCoachId;
}
