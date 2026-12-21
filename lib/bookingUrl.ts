import type { PublicBath, PublicDay, PublicSlot } from './yclientsAvailability.ts';

export type CalendarSlot = PublicSlot;
export type CalendarDay = PublicDay;
export type CalendarBath = PublicBath;
export type BookingService = PublicBath['bookingServices'][number];

export const formatWidgetDateTime = (date: string, time: string) => {
  const [year, month, day] = date.split('-');
  const [hours, minutes] = time.split(':');
  return `${year.slice(2)}${day}${month}${hours}${minutes}`;
};

export const buildBookingUrl = (
  baseUrl: string,
  companyId: string,
  bath: Pick<CalendarBath, 'staffId'>,
  date: string,
  time: string,
  service: Pick<BookingService, 'serviceId'>,
) => {
  const url = new URL(baseUrl);
  url.pathname = `/company/${companyId}/create-record/record`;
  url.searchParams.set('o', `m${bath.staffId}s${service.serviceId}d${formatWidgetDateTime(date, time)}`);
  return url.toString();
};
