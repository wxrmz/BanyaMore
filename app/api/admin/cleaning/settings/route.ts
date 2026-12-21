import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { DEFAULT_CLEANING_MINUTES, getCleaningSettings, parseCleaningSettings, saveCleaningSettings } from '@/lib/cleaning';
import { workerBaths } from '@/lib/workerRecords';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const view = async () => {
  const settings = await getCleaningSettings();
  return {
    ok: true,
    baths: workerBaths().map((bath) => ({
      id: bath.id,
      title: bath.title,
      durationMinutes: settings.durations[bath.id] ?? DEFAULT_CLEANING_MINUTES,
    })),
  };
};

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  return NextResponse.json(await view());
}

export async function PUT(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;

  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const settings = parseCleaningSettings(parsed.body);
  if (typeof settings === 'string') return NextResponse.json({ ok: false, message: settings }, { status: 400 });

  await saveCleaningSettings(settings);
  return NextResponse.json(await view());
}
