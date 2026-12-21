import { randomBytes } from 'crypto';
import type { FinancePayment } from './defaultMapping.ts';
import { EMPTY_MAPPING_STORE, resolveMapping, type FinanceMappingStore } from './engine.ts';
import { FINANCE_BLOCKS, SOLD_ITEMS_ROW, TRANSFER_ROW, type FinanceBlockId } from './structure.ts';

const MAX_TEXT = 200;
const isText = (value: unknown, max = MAX_TEXT): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isArticleId = (value: unknown): value is string => typeof value === 'string' && /^\d{1,15}$/.test(value);
const isItemKey = (value: unknown): value is string => typeof value === 'string' && /^(service|good):\d{1,15}$/.test(value);
const isPayment = (value: unknown): value is FinancePayment => value === 'cash' || value === 'cashless';
const isBlock = (value: unknown): value is FinanceBlockId => FINANCE_BLOCKS.some((block) => block.id === value);

export function normalizeMappingStore(value: unknown): FinanceMappingStore {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<FinanceMappingStore>;
  const object = <T>(input: unknown) => (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, T>;
  return {
    articles: Object.fromEntries(Object.entries(object<FinanceMappingStore['articles'][string]>(raw.articles))
      .filter(([id, rule]) => isArticleId(id) && rule && typeof rule === 'object' && typeof rule.row === 'string')
      .map(([id, rule]) => [id, {
        row: rule.row,
        ...(isText(rule.basis) ? { basis: rule.basis } : {}),
        ...(Array.isArray(rule.commentRules) ? { commentRules: rule.commentRules.filter((item) => item && isText(item.contains) && typeof item.row === 'string') } : {}),
        ...(isPayment(rule.payment) ? { payment: rule.payment } : {}),
      }])),
    items: Object.fromEntries(Object.entries(object<unknown>(raw.items)).filter(([key, row]) => isItemKey(key) && typeof row === 'string')) as Record<string, string>,
    customRows: Array.isArray(raw.customRows) ? raw.customRows.filter((row) => row && isText(row.key) && isText(row.title) && isBlock(row.block)) : [],
    accounts: Object.fromEntries(Object.entries(object<unknown>(raw.accounts)).filter(([, payment]) => isPayment(payment))) as Record<string, FinancePayment>,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export type MappingAction = Record<string, unknown> & { type?: unknown };

export function applyMappingAction(store: FinanceMappingStore, action: MappingAction): string | null {
  const rows = resolveMapping(store).rows;
  const rowExists = (key: unknown) => typeof key === 'string' && rows.some((row) => row.key === key);
  switch (action.type) {
    case 'setArticle': {
      if (!isArticleId(action.articleId)) return 'Некорректный ID статьи.';
      const row = action.row;
      if (!(row === SOLD_ITEMS_ROW || row === TRANSFER_ROW || rowExists(row))) return 'Неизвестная строка отчёта.';
      const rules = action.commentRules ?? [];
      if (!Array.isArray(rules) || rules.length > 20) return 'Слишком много правил по комментарию.';
      for (const rule of rules) {
        if (!rule || !isText(rule.contains) || !rowExists(rule.row)) return 'Правило по комментарию заполнено неверно.';
      }
      if (action.basis !== undefined && action.basis !== '' && !isText(action.basis)) return 'Основание — до 200 символов.';
      if (action.payment !== undefined && action.payment !== null && !isPayment(action.payment)) return 'Некорректный способ оплаты.';
      if (!store.articles[action.articleId] && Object.keys(store.articles).length >= 1000) return 'Слишком много правил.';
      store.articles[action.articleId] = {
        row: row as string,
        ...(isText(action.basis) ? { basis: action.basis.trim() } : {}),
        ...(rules.length ? { commentRules: rules.map((rule: { contains: string; row: string }) => ({ contains: rule.contains.trim(), row: rule.row })) } : {}),
        ...(isPayment(action.payment) ? { payment: action.payment } : {}),
      };
      return null;
    }
    case 'resetArticle':
      if (!isArticleId(action.articleId)) return 'Некорректный ID статьи.';
      delete store.articles[action.articleId];
      return null;
    case 'setItem':
      if (!isItemKey(action.itemKey)) return 'Некорректная позиция.';
      if (!rowExists(action.row)) return 'Неизвестная строка отчёта.';
      if (!store.items[action.itemKey] && Object.keys(store.items).length >= 5000) return 'Слишком много правил.';
      store.items[action.itemKey] = action.row as string;
      return null;
    case 'resetItem':
      if (!isItemKey(action.itemKey)) return 'Некорректная позиция.';
      delete store.items[action.itemKey];
      return null;
    case 'addRow': {
      if (!isBlock(action.block)) return 'Неизвестный блок.';
      if (!isText(action.title)) return 'Название строки — от 1 до 200 символов.';
      const title = action.title.trim();
      const block = action.block;
      if (rows.some((row) => row.block === block && row.title.toLocaleLowerCase('ru-RU') === title.toLocaleLowerCase('ru-RU'))) {
        return 'Такая строка в блоке уже есть.';
      }
      if (store.customRows.length >= 100) return 'Слишком много своих строк.';
      store.customRows.push({ key: `${block}.custom_${randomBytes(4).toString('hex')}`, title, block });
      return null;
    }
    case 'renameRow': {
      const row = store.customRows.find((candidate) => candidate.key === action.key);
      if (!row) return 'Переименовать можно только свою строку.';
      if (!isText(action.title)) return 'Название строки — от 1 до 200 символов.';
      row.title = action.title.trim();
      return null;
    }
    case 'removeRow': {
      const key = action.key;
      if (!store.customRows.some((row) => row.key === key)) return 'Удалить можно только свою строку.';
      const used = Object.values(store.articles).some((rule) => rule.row === key || rule.commentRules?.some((comment) => comment.row === key))
        || Object.values(store.items).includes(key as string);
      if (used) return 'Строка используется в сопоставлении — сначала перенесите статьи.';
      store.customRows = store.customRows.filter((row) => row.key !== key);
      return null;
    }
    case 'setAccount':
      if (!isArticleId(action.accountId)) return 'Некорректный ID кассы.';
      if (action.payment === null) delete store.accounts[action.accountId];
      else if (isPayment(action.payment)) store.accounts[action.accountId] = action.payment;
      else return 'Некорректный способ оплаты.';
      return null;
    default:
      return 'Неизвестное действие.';
  }
}

export { EMPTY_MAPPING_STORE };
