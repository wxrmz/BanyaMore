import { readJson, updateJson } from './jsonStore.ts';

export const CALENDAR_NOTE_MAX_LENGTH = 180;

export type CalendarNote = {
  text: string;
  updatedAt: string | null;
};

const FILE = 'calendar-note.json';

const emptyCalendarNote: CalendarNote = {
  text: '',
  updatedAt: null,
};

export const normalizeCalendarNoteText = (value: string) => value.replace(/\s+/g, ' ').trim();

export async function readCalendarNote(): Promise<CalendarNote> {
  const data = await readJson<Partial<CalendarNote> | null>(FILE, emptyCalendarNote);

  return {
    text: typeof data?.text === 'string' ? normalizeCalendarNoteText(data.text) : '',
    updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : null,
  };
}

export async function writeCalendarNote(text: string): Promise<CalendarNote> {
  const normalizedText = normalizeCalendarNoteText(text);

  if (normalizedText.length > CALENDAR_NOTE_MAX_LENGTH) {
    throw new Error(`Text is longer than ${CALENDAR_NOTE_MAX_LENGTH} characters.`);
  }

  const note: CalendarNote = {
    text: normalizedText,
    updatedAt: new Date().toISOString(),
  };

  await updateJson<CalendarNote>(FILE, emptyCalendarNote, (current) => {
    Object.assign(current, note);
  });

  return note;
}
