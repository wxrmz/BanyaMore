import { after } from 'next/server';
import { runWorkerPoll } from '@/lib/jobs/workerJobs';
import { runWatches } from '@/lib/clientAlerts';
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { messageTemplates, saveMessageTemplate } from '@/lib/adminMessageTemplates';
import { readJsonBody, RequestBodyTooLargeError } from '@/lib/requestBody';
import { extensionPrice, scheduleRecords, scheduleText, serviceKind, validDay, visibleJournalCards } from '@/lib/yclientsJournal';
import { DEFAULT_BATHS } from '@/lib/yclientsConfig';
import { changeJournal, idOf, journalError, str } from '@/lib/yclientsJournalActions';
import { autoPrepay } from '@/lib/yclientsAutoPrepay';
import { DISPATCH_LABELS, kitchenDispatchOf, sendKitchenOrder } from '@/lib/kitchenDispatch';
import { kitchenItemsOf } from '@/lib/kitchen';
import { freshJournalRecord } from '@/lib/yclientsJournalActions';
import { JournalError } from '@/lib/yclientsJournal';
import { clock } from '@/lib/workerRecords';
import type { RawRecord } from '@/lib/yclientsReports';
import { currentKitchenServiceIds, getCatalog } from '@/lib/yclientsReports';
import { changeExpense, expensesView } from '@/lib/yclientsExpenses';
import { addClientNote, customerCard, saveClientCategories, searchCustomers } from '@/lib/yclientsCustomers';
import { readKitchenComments } from '@/lib/kitchenComments';
import { changeVisitPayment, journalInvoice, visitPaymentView } from '@/lib/yclientsPayments';
import { changeVisitGoods, createReceipt, deleteReceipt, saleStock, saveVisit, stockView } from '@/lib/yclientsStock';
import { invalidateFinanceData } from '@/lib/finance/data';
import { serializeYclientsMutation } from '@/lib/yclientsMutationQueue';
import { invalidateYclientsReads } from '@/lib/yclientsTransport';
import { vladivostokDate } from '@/lib/vladivostokTime';

async function kitchenRecord(id: number) {
  const [record, comments, kitchenIds] = await Promise.all([freshJournalRecord(id), readKitchenComments(),
    currentKitchenServiceIds().catch(() => new Set<number>())]);
  if (record.deleted || Number(record.attendance ?? record.visit_attendance) === -1) throw new JournalError('Запись закрыта: заказ не отправлен.', 409);
  const flagged: RawRecord = { ...record, kitchen_comment: comments[String(id)],
    services: record.services?.map((service) => ({ ...service, is_kitchen: kitchenIds.has(Number(service.id)) || service.is_kitchen })) };
  return flagged as Parameters<typeof kitchenItemsOf>[0];
}

const fail = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status });
const done = (data: unknown) => NextResponse.json({ ok: true, data });

export async function GET(request: Request) {
  const guard = await requireSession(request);
  if (guard.response) return guard.response;
  const search = new URL(request.url).searchParams;
  try {
    switch (search.get('view')) {
      case 'templates': return done((await messageTemplates(guard.session.login)).items);
      case 'customers': return done(await searchCustomers(str(search.get('q'), 120)));
      case 'customer': return done(await customerCard(idOf(search.get('id')), Math.min(100, idOf(search.get('page') ?? 1))));
      case 'expenses': return done(await expensesView());
      case 'stock': return done(await stockView());
      case 'saleStock': return done(await saleStock());
      case 'payment': return done(await visitPaymentView(idOf(search.get('id')), guard.session.role, {
        phone: str(search.get('phone'), 40), number: str(search.get('number'), 80),
      }));
      case 'catalog': {
        const catalog = await getCatalog();
        return done(catalog.services.filter((item) => item.id).map((item) => ({
          id: item.id, title: item.title, price: Number(item.price_min) === Number(item.price_max) ? Number(item.price_min) || 0 : 0,
          kind: serviceKind(Number(item.id), /кухня/i.test(catalog.serviceCategoryByService.get(Number(item.id)) ?? '')), staffIds: item.staff?.map((person) => Number(person.id)),
        })));
      }
      case 'extensionPrices': {
        const bath = DEFAULT_BATHS.find((item) => item.id === search.get('bath'));
        if (!bath) throw new JournalError('Выберите баню.');
        const { services } = await getCatalog();
        return done({ 30: extensionPrice(bath.staffId, 30, services), 60: extensionPrice(bath.staffId, 60, services) });
      }
      case 'journal':
      case 'free':
      case 'busy': {
        const date = validDay(search.get('date') ?? vladivostokDate(), guard.session.role);
        const records = await scheduleRecords(date, true);
        validDay(date, guard.session.role);
        const view = search.get('view');
        if (view === 'free' || view === 'busy') return done(scheduleText(records, date, view));
        const [comments, kitchenIds] = await Promise.all([readKitchenComments(), currentKitchenServiceIds().catch(() => new Set<number>())]);
        const recordsById = new Map(records.map((record) => [Number(record.id), record]));
        const cards = visibleJournalCards(records.map((record) => ({
          ...record, kitchen_comment: comments[String(record.id)],
        })), date, kitchenIds);
        const results = await Promise.all(cards.map(async (card) => ({
          ...card, ...await journalInvoice(recordsById.get(card.id)!).catch(() => null),
        })));
        validDay(date, guard.session.role);
        return done(results);
      }
      case 'kitchenDispatch': {
        const order = await kitchenDispatchOf(idOf(search.get('id')));
        return done(order && { status: order.status, label: DISPATCH_LABELS[order.status], sentAt: clock(order.sentAt), delivered: order.delivered !== false,
          items: order.items.map((item) => ({ name: item.name, qty: item.qty })) });
      }
      default: return fail('Неизвестный раздел.', 400);
    }
  } catch (cause) {
    const error = journalError(cause);
    return fail(error.message, error.status);
  }
}

export async function POST(request: Request) {
  const guard = await requireSession(request);
  if (guard.response) return guard.response;
  let body: unknown;
  try { body = await readJsonBody(request); }
  catch (error) { return fail('Не удалось прочитать запрос.', error instanceof RequestBodyTooLargeError ? 413 : 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Некорректный запрос.', 400);
  const values = body as Record<string, unknown>;
  try {
    if (values.action === 'template') return done(await saveMessageTemplate(guard.session.login, values));
    const action = values.action;
    const key = action === 'deleteExpense' ? `expense:${String(values.id)}`
        : action === 'clientNote' || action === 'clientCategories' ? `client:${String(values.id)}` : 'visits';
    let result: unknown = null;
    const change = async () => {
      if (action === 'autoPrepay') {
        const prepay = await autoPrepay(idOf(values.id), guard.session.role);
        result = { ...prepay, message: `Автопредоплата: статус «Подтвердил» ${prepay.confirmed === 'done' ? 'установлен' : 'уже был'}, предоплата ${prepay.amount} ₽ ${prepay.payment === 'done' ? 'проведена' : 'уже была проведена — повторного платежа нет'}.` };
      }
      else if (action === 'sendKitchen') {
        const record = await kitchenRecord(idOf(values.id));
        const sent = await sendKitchenOrder(record, guard.session.name || guard.session.login);
        result = { state: sent.state, message: !sent.delivered
          ? 'Заказ сохранён, но уведомление повару не доставлено (нет подписанных поваров или ошибка отправки). Нажмите «Отправить заказ повару» ещё раз.'
          : sent.state === 'sent'
          ? `Заказ отправлен повару: ${sent.order.items.length} поз. одним уведомлением.`
          : `Этот состав уже отправлен повару в ${clock(sent.order.sentAt)} · ${DISPATCH_LABELS[sent.order.status]}. Повторного уведомления нет.` };
      }
      else if (action === 'clientNote') await addClientNote(values);
      else if (action === 'clientCategories') await saveClientCategories(values);
      else if (action === 'pay' || action === 'issueCard' || action === 'grantPromo' || action === 'cancelPromo') await changeVisitPayment(values, guard.session.role);
      else if (action === 'addGood' || action === 'deleteGood') await changeVisitGoods(values, guard.session);
      else if (action === 'saveVisit') await saveVisit(values, guard.session);
      else if (action === 'createReceipt') await createReceipt(values, guard.session.login);
      else if (action === 'deleteReceipt' || action === 'deleteReceiptItem') await deleteReceipt(values, guard.session.login);
      else if (action === 'addExpense' || action === 'deleteExpense') await changeExpense(values, guard.session.login);
      else await changeJournal(values, guard.session);
    };
    if (action === 'createReceipt' || action === 'deleteReceipt' || action === 'deleteReceiptItem' || action === 'addExpense') await change();
    else await serializeYclientsMutation(key, change);
    invalidateYclientsReads();
    invalidateFinanceData();
    if (process.env.DISABLE_SCHEDULER !== '1') {
      if (['status', 'move', 'deleteService', 'replaceRental'].includes(String(action))) after(() => runWatches());
      if (['book','status','move','saveVisit','autoExtend','deleteService','replaceRental'].includes(String(action))) after(() => runWorkerPoll());
    }
    return done(result);
  } catch (cause) {
    const error = journalError(cause);
    return fail(error.message, error.status);
  }
}
