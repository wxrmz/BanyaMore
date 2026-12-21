export type WorkAction = 'start' | 'done' | 'problem';
export type WorkEvent = { action: WorkAction; by: string; at: string; text?: string };

export function recordWorkAction(events: WorkEvent[], action: WorkAction, by: string, now: number, details = '') {
  const text = details.slice(0, 300);
  if (action === 'start' && events.some((item) => item.action === 'start' || item.action === 'done')) return null;
  if (action === 'done' && events.some((item) => item.action === 'done')) return null;
  if (action === 'problem' && events.some((item) => item.action === 'problem' && item.by === by && item.text === text)) return null;
  const event = { action, by: by.slice(0, 80), at: new Date(now).toISOString(), ...(action === 'problem' ? { text } : {}) };
  events.push(event);
  return event;
}
