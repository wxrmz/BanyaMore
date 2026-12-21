import { readJson, updateJson } from './jsonStore.ts';

const FILE = 'kitchen-comments.json';
export const readKitchenComments = () => readJson<Record<string, string>>(FILE, {});
export const setKitchenComment = (recordId: number, comment: string) =>
  updateJson<Record<string, string>>(FILE, {}, (store) => { store[String(recordId)] = comment.slice(0, 300); });
