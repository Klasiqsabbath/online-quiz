import Link from 'next/link';

import { TodayScheduleWidget } from '@/components/today-schedule-widget';
import type { Booking } from '@/components/today-schedule-widget';

function todayAt(hours: number, minutes = 0) {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

function yesterdayAt(hours: number, minutes = 0) {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

const bookings: Booking[] = [
  {
    id: 'bk-101',
    title: 'General consultation with Ama Boateng',
    resource: 'Clinic Room 2',
    type: 'Consultation',
    status: 'confirmed',
    start_time: todayAt(9),
    end_time: todayAt(9, 30),
  },
  {
    id: 'bk-102',
    title: 'Follow-up appointment for Kwesi Mensah',
    resource: 'Dr. Mensah',
    type: 'Follow-up',
    status: 'pending',
    start_time: todayAt(11, 15),
    end_time: todayAt(11, 45),
  },
  {
    id: 'bk-103',
    title: 'Vaccination slot',
    resource: 'Nurse Station',
    type: 'Immunization',
    status: 'cancelled',
    start_time: todayAt(14),
    end_time: todayAt(14, 20),
  },
  {
    id: 'bk-099',
    title: 'Previous day lab review',
    resource: 'Lab Desk',
    type: 'Review',
    status: 'completed',
    start_time: yesterdayAt(16),
    end_time: yesterdayAt(16, 30),
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-indigo-700">Booking Management</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
                Hotel Clinic Dashboard
              </h1>
              <p className="mt-2 max-w-xl text-sm text-slate-500">
                Monitor upcoming appointments, resources, and patient flow from one operational
                view.
              </p>
            </div>
            <div className="flex gap-3">
              <Link
                href="/register"
                className="inline-flex h-10 items-center justify-center rounded-md bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                Register
              </Link>
              <Link
                href="/login"
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                Log in
              </Link>
            </div>
          </div>
        </section>

        <TodayScheduleWidget bookings={bookings} className="lg:row-span-2" />

        <section className="grid min-w-0 gap-4 sm:grid-cols-3">
          {[
            ['Open bookings', '18'],
            ['Confirmed today', '7'],
            ['Resources active', '5'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-slate-500">{label}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-950">{value}</p>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
