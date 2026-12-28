import { useEffect, useState } from 'react';
import { toWall } from '../time/zone';

/** The wall clock of the zone, moved every minute. */
export function useNow(zone: string): Date {
  const [instant, setInstant] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setInstant(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return toWall(instant, zone);
}
