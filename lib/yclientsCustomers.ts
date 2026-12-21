import { JournalError } from './yclientsJournal.ts';
import { type RawRecord } from './yclientsReports.ts';
import { yclientsRequest } from './yclientsApi.ts';
import { YCLIENTS_COMPANY_ID as company } from './yclientsConfig.ts';
import { getYclientsRights, hasYclientsRight } from './yclientsRights.ts';
import { idOf, str } from './yclientsJournalActions.ts';

type Category = { id: number; title?: string; deleted?: number | boolean };
type Note = { id: number; text?: string; type?: string; create_date?: string };
const categoriesForCompany = () => yclientsRequest<Category[]>(`/labels/${company}/clients`);
const notesPath = (id: number) => `/company/${company}/clients/${id}/comments`;
type Agreement = { is_personal_data_processing_allowed?: boolean | number; is_newsletter_allowed?: boolean | number };
type RawClient = {
  id: number; name?: string; display_name?: string; surname?: string; patronymic?: string; phone?: string; email?: string; birth_date?: string;
  visits?: number; paid?: number; balance?: number; discount?: number; comment?: string; categories?: Array<{ id: number; title?: string }>;
  client_agreements?: Agreement | Agreement[];
};

function clientSummary(client: RawClient) {
  return {
    id: Number(client.id), name: client.name ?? '', surname: client.surname ?? '', patronymic: client.patronymic ?? '',
    label: client.display_name || [client.surname, client.name, client.patronymic].filter(Boolean).join(' '),
    phone: client.phone ?? '', email: client.email ?? '',
  };
}

export async function searchCustomers(query: string) {
  const text = query.replace(/[+()\-.]/g, ' ').trim();
  const phone = text.replace(/\D/g, '');
  const name = text.replace(/[\d\s]+/g, ' ').trim();
  if (phone && phone.length < 4) throw new JournalError('Введите от четырёх цифр телефона.');
  if (!phone && name.length < 2) return [];
  const fields = ['id', 'name', 'surname', 'patronymic', 'display_name', 'phone', 'email'];
  const parts = [...(phone ? [phone] : []), ...name.split(/\s+/).filter(Boolean)];
  const data = await yclientsRequest<RawClient[]>(`/company/${company}/clients/search`, {
    method: 'POST', body: JSON.stringify({ page: 1, page_size: 30, fields, operation: 'AND',
      filters: parts.map((value) => ({ type: 'quick_search', state: { value } })),
    }),
  });
  return data.map(clientSummary);
}

export async function customerCard(id: number, page: number) {
  const query = new URLSearchParams({ client_id: String(id), page: String(page), count: '20' });
  const [client, visits, notes, choices, rights] = await Promise.all([
    yclientsRequest<RawClient>(`/client/${company}/${id}`, undefined, { force: true }),
    yclientsRequest<RawRecord[]>(`/records/${company}?${query}&include_finance_transactions=1`, undefined, { force: true }),
    page === 1 ? yclientsRequest<Note[]>(notesPath(id), undefined, { force: true }).catch(() => []) : Promise.resolve([] as Note[]),
    page === 1 ? categoriesForCompany().catch(() => []) : Promise.resolve([] as Category[]),
    getYclientsRights(),
  ]);
  const agreements = Array.isArray(client.client_agreements) ? client.client_agreements[0] : client.client_agreements;
  return {
    ...clientSummary(client), birthDate: client.birth_date, visitsCount: client.visits, comment: client.comment,
    paid: client.paid, balance: client.balance, discount: client.discount, categories: client.categories,
    categoryChoices: choices.filter((choice) => !choice.deleted),
    mayEditCategories: hasYclientsRight(rights, 'clients', 'clients_edit_access'),
    mayAddNote: hasYclientsRight(rights, 'clients', 'client_comments_add_access'),
    notes: notes.filter((note) => note.text && note.type !== 'file').map((note) => ({ id: note.id, text: note.text, date: note.create_date })),
    agreements: { personal: agreements?.is_personal_data_processing_allowed, newsletter: agreements?.is_newsletter_allowed },
    more: visits.length === 20,
    visits: visits.filter((visit) => !visit.deleted).map((visit) => ({
      id: visit.id, date: visit.datetime ?? visit.date, status: Number(visit.attendance ?? visit.visit_attendance ?? 0),
      paid: visit.finance_transactions?.reduce((sum, tx) => sum + (tx.deleted ? 0 : Math.round(Number(tx.amount ?? 0) * 100)), 0),
      staff: visit.staff?.name, services: visit.services?.filter((item) => !item.deleted).map((item) => item.title),
      goods: visit.goods_transactions?.filter((item) => !item.deleted).map((item) => ({ title: item.title, quantity: Math.abs(Number(item.amount) || 0) })),
    })),
  };
}

export async function addClientNote(body: Record<string, unknown>) {
  const id = idOf(body.id);
  if (!hasYclientsRight(await getYclientsRights(), 'clients', 'client_comments_add_access')) {
    throw new JournalError('В YCLIENTS требуется право добавления заметок.', 403);
  }
  const note = str(body.note, 1000);
  if (!note) throw new JournalError('Введите заметку.');
  await yclientsRequest(notesPath(id), { method: 'POST', body: JSON.stringify({ text: note }) });
}

export async function saveClientCategories(body: Record<string, unknown>) {
  if (!hasYclientsRight(await getYclientsRights(), 'clients', 'clients_edit_access')) {
    throw new JournalError('В YCLIENTS требуется право редактирования клиентов.', 403);
  }
  const id = idOf(body.id);
  if (!Array.isArray(body.categories) || body.categories.length > 100) throw new JournalError('Проверьте список категорий.');
  const categories = [...new Set(body.categories.map(idOf))];
  const choices = await categoriesForCompany();
  if (categories.some((category) => !choices.some((choice) => Number(choice.id) === category && !choice.deleted))) {
    throw new JournalError('Одна из категорий больше недоступна.', 409);
  }
  const path = `/client/${company}/${id}`;
  const client = await yclientsRequest<RawClient>(path, undefined, { force: true });
  const old = (client.categories ?? []).map((choice) => Number(choice.id)).sort((a, b) => a - b);
  if (old.join(',') !== body.previous) throw new JournalError('Категории изменились. Обновите карточку.', 409);
  const kept = Object.fromEntries((['surname', 'patronymic', 'email', 'sex_id', 'importance_id', 'discount', 'card', 'comment', 'sms_check', 'sms_not'] as const)
    .map((key) => [key, (client as Record<string, unknown>)[key]]).filter(([, value]) => value !== undefined && value !== null));
  const birth = /^\d{4}-\d{2}-\d{2}$/.test(client.birth_date ?? '') && !client.birth_date!.startsWith('0000') ? { birth_date: client.birth_date } : {};
  await yclientsRequest(path, { method: 'PUT', body: JSON.stringify({
    ...kept, ...birth, name: client.name, phone: client.phone, labels: categories,
  }) });
  const after = await yclientsRequest<RawClient>(path, undefined, { force: true });
  if ((after.categories ?? []).map((choice) => Number(choice.id)).sort((a, b) => a - b).join(',') !== categories.sort((a, b) => a - b).join(',')) {
    throw new JournalError('Изменения категорий не подтверждены YCLIENTS.', 409);
  }
}
