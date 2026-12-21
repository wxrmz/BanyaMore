import { yclientsRequest } from './yclientsApi.ts';
import { YCLIENTS_COMPANY_ID } from './yclientsConfig.ts';

type RightValue = boolean | number | number[];
type Rights = Record<string, Record<string, RightValue> | undefined>;
export const getYclientsRights = () => yclientsRequest<Rights>(`/user/permissions/${YCLIENTS_COMPANY_ID}`);
export const hasYclientsRight = (rights: Rights, group: string, name: string) => {
  const value = rights[group]?.[name];
  return value === true || value === 1;
};
