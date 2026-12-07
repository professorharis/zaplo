'use client';

import { MainArea } from '@/components/Assistant/MainPage';

/** "/" route: MainArea handles both guest and signed-in users. */
export default function HomePage() {
  return <MainArea />;
}