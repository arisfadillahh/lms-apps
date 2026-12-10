'use client';

import { useActionState, useId, type ReactNode } from 'react';

type State = { error?: string; message?: string };

export default function ExtraForm({ action, label, className, children }: {
  action: (state: State, inputs: FormData) => Promise<State>;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  const statusId = useId();

  return (
    <form aria-label={label} aria-describedby={statusId} action={dispatch} className={className}>
      <fieldset disabled={pending} className="min-w-0 space-y-3 disabled:opacity-60">
        {children}
      </fieldset>
      <div id={statusId} className="text-sm font-semibold">
        {state.error && <p role="alert" className="mt-2 text-red-700">{state.error}</p>}
        {!state.error && state.message && <p role="status" className="mt-2 text-emerald-800">{state.message}</p>}
      </div>
    </form>
  );
}
