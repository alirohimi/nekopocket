// The encrypted coach store retains at most 200 active-thread messages.
// Every local context resolver uses that same horizon and its own explicit
// topic boundaries instead of an unrelated 8/12-user-turn cutoff.
export const COACH_THREAD_CONTEXT_LIMIT=200;
export function boundedCoachHistory<T>(history:readonly T[]):readonly T[]{
 return history.slice(-COACH_THREAD_CONTEXT_LIMIT);
}
