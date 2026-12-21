export async function readApiJson<T>(response: Response): Promise<T> {
  if ((response.headers.get('content-type') ?? '').includes('application/json')) return await response.json() as T;
  throw new Error(response.status === 504
    ? 'YCLIENTS отвечает долго, отчёт ещё собирается. Обновите страницу через минуту.'
    : `Сервер временно недоступен (код ${response.status}). Повторите через минуту.`);
}
