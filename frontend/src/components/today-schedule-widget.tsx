'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { CalendarClock, Clock, MapPin, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import { cn } from '@/lib/utils';

export type Booking = {
  id: string;
  title: string;
  resource: string;
  type: string;
  status: string;
  start_time: string;
  end_time: string;
};

type TodayScheduleWidgetProps = {
  bookings: Booking[];
  className?: string;
};

const statusStyles: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-rose-50 text-rose-700 ring-rose-200',
  canceled: 'bg-rose-50 text-rose-700 ring-rose-200',
  completed: 'bg-slate-100 text-slate-700 ring-slate-200',
};

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
});

function isSameLocalDay(date: Date, compareTo: Date) {
  return (
    date.getFullYear() === compareTo.getFullYear() &&
    date.getMonth() === compareTo.getMonth() &&
    date.getDate() === compareTo.getDate()
  );
}

function formatStatus(status: string) {
  return status
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '--';
  }

  return timeFormatter.format(date);
}

export function TodayScheduleWidget({ bookings, className }: TodayScheduleWidgetProps) {
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);

  const todaysBookings = useMemo(() => {
    const today = new Date();

    return bookings
      .filter((booking) => {
        const startDate = new Date(booking.start_time);
        return !Number.isNaN(startDate.getTime()) && isSameLocalDay(startDate, today);
      })
      .sort(
        (firstBooking, secondBooking) =>
          new Date(firstBooking.start_time).getTime() -
          new Date(secondBooking.start_time).getTime(),
      );
  }, [bookings]);

  return (
    <Dialog.Root
      open={selectedBooking !== null}
      onOpenChange={(open) => {
        if (!open) {
          setSelectedBooking(null);
        }
      }}
    >
      <section
        className={cn(
          'rounded-lg border border-slate-200 bg-white shadow-sm',
          'min-w-0 overflow-hidden',
          className,
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-950">Today&apos;s Schedule</h2>
              <p className="text-xs text-slate-500">{todaysBookings.length} bookings today</p>
            </div>
          </div>
        </div>

        {todaysBookings.length === 0 ? (
          <div className="flex min-h-48 items-center justify-center px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-500">Nothing scheduled today.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {todaysBookings.map((booking) => {
              const statusKey = booking.status.toLowerCase();

              return (
                <li key={booking.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedBooking(booking)}
                    className="grid min-h-0 w-full grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
                  >
                    <span className="text-sm font-semibold text-indigo-700">
                      {formatTime(booking.start_time)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-950">
                        {booking.title}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{booking.resource}</span>
                      </span>
                    </span>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                        statusStyles[statusKey] ?? 'bg-slate-100 text-slate-700 ring-slate-200',
                      )}
                    >
                      {formatStatus(booking.status)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-slate-200 bg-white p-5 shadow-xl focus:outline-none">
          {selectedBooking ? (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Dialog.Title className="truncate text-lg font-semibold text-slate-950">
                    {selectedBooking.title}
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-slate-500">
                    Booking details for {selectedBooking.resource}
                  </Dialog.Description>
                </div>
                <Dialog.Close className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">Close booking details</span>
                </Dialog.Close>
              </div>

              <dl className="mt-5 grid gap-3 text-sm">
                <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Time</dt>
                  <dd className="flex items-center gap-1.5 font-medium text-slate-900">
                    <Clock className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                    {formatTime(selectedBooking.start_time)} - {formatTime(selectedBooking.end_time)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Resource</dt>
                  <dd className="truncate font-medium text-slate-900">{selectedBooking.resource}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Type</dt>
                  <dd className="font-medium text-slate-900">{selectedBooking.type}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Status</dt>
                  <dd
                    className={cn(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                      statusStyles[selectedBooking.status.toLowerCase()] ??
                        'bg-slate-100 text-slate-700 ring-slate-200',
                    )}
                  >
                    {formatStatus(selectedBooking.status)}
                  </dd>
                </div>
              </dl>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
