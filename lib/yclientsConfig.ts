import type { BathId } from './freeWindows.ts';
import { BANYA_MORE_YCLIENTS_COMPANY_ID } from './yclientsFinanceConfig.ts';

export type BookingService = {
  durationMinutes: number;
  label: string;
  serviceId: number;
};

export type BathConfig = {
  id: BathId;
  shortTitle: string;
  title: string;
  serviceId: number;
  staffId: number;
  bookingServices: BookingService[];
};

export const API_BASE = 'https://api.yclients.com/api/v1';
export const YCLIENTS_COMPANY_ID = process.env.YCLIENTS_COMPANY_ID ?? BANYA_MORE_YCLIENTS_COMPANY_ID;

const BOOKING_SERVICE_DURATIONS = [
  { durationMinutes: 120, label: '2 часа' },
  { durationMinutes: 150, label: '2 часа 30 минут' },
  { durationMinutes: 180, label: '3 часа' },
  { durationMinutes: 210, label: '3 часа 30 минут' },
  { durationMinutes: 240, label: '4 часа' },
  { durationMinutes: 270, label: '4 часа 30 минут' },
  { durationMinutes: 300, label: '5 часов' },
  { durationMinutes: 330, label: '5 часов 30 минут' },
  { durationMinutes: 360, label: '6 часов' },
  { durationMinutes: 390, label: '6 часов 30 минут' },
  { durationMinutes: 420, label: '7 часов' },
  { durationMinutes: 450, label: '7 часов 30 минут' },
  { durationMinutes: 480, label: '8 часов' },
  { durationMinutes: 510, label: '8 часов 30 минут' },
  { durationMinutes: 540, label: '9 часов' },
  { durationMinutes: 570, label: '9 часов 30 минут' },
  { durationMinutes: 600, label: '10 часов' },
];

const makeBookingServices = (serviceIds: number[]) =>
  BOOKING_SERVICE_DURATIONS.map((duration, index) => ({
    ...duration,
    serviceId: serviceIds[index],
  })).filter((service) => Number.isFinite(service.serviceId));
export const DEFAULT_BATHS: BathConfig[] = [
  {
    id: 'small', shortTitle: 'МБ',
    title: 'Малая баня',
    serviceId: Number(process.env.YCLIENTS_SMALL_BATH_SERVICE_ID ?? 20671398),
    staffId: Number(process.env.YCLIENTS_SMALL_BATH_STAFF_ID ?? 3872281),
    bookingServices: makeBookingServices([
      20671398, 20671401, 20671404, 20671407, 20671410, 20671413, 20671416, 20671419, 20671422,
      20671428, 20671431, 20671434, 20671440, 20671443, 20671449, 20671455, 20671386,
    ]),
  },
  {
    id: 'big-1', shortTitle: 'ББ1',
    title: 'Большая баня 1',
    serviceId: Number(process.env.YCLIENTS_BIG_BATH_1_SERVICE_ID ?? 20671209),
    staffId: Number(process.env.YCLIENTS_BIG_BATH_1_STAFF_ID ?? 3873893),
    bookingServices: makeBookingServices([
      20671209, 20671212, 20671215, 20671218, 20671221, 20671224, 20671227, 20671230, 20671233,
      20671236, 20671239, 20671242, 20671248, 20671251, 20671260, 20671266, 20671200,
    ]),
  },
  {
    id: 'big-2', shortTitle: 'ББ2',
    title: 'Большая баня 2',
    serviceId: Number(process.env.YCLIENTS_BIG_BATH_2_SERVICE_ID ?? 20671305),
    staffId: Number(process.env.YCLIENTS_BIG_BATH_2_STAFF_ID ?? 3873916),
    bookingServices: makeBookingServices([
      20671305, 20671308, 20671314, 20671317, 20671323, 20671326, 20671332, 20671335, 20671341,
      20671344, 20671347, 20671350, 20671353, 20671356, 20671362, 20671365, 20671299,
    ]),
  },
];

export const bathDefinitions = DEFAULT_BATHS.map(({ id, title, shortTitle, staffId }) => ({ id, title, shortTitle, staffId }));
export const CAFE = { id: 'cafe', title: 'Кафе', shortTitle: 'Кафе', staffId: 3922514 };
