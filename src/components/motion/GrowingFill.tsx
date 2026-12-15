// CP23: a progress fill that grows to its value when it first appears (badge progress), instead of
// simply being there. Transform only (scaleX from the left), once, and not at all under Reduce Motion or
// without the proposed motion system - then it is exactly the plain fill it replaces.
import { useLayoutEffect, useRef } from 'react';
import { enter } from '@/lib/motion/animate';
import { cn } from '@/lib/utils';

export function GrowingFill({ fraction, className }: { fraction: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.style.transformOrigin = 'left center';
    enter(ref.current, { transform: 'scaleX(0)' }, { duration: 'celebrate', delay: 120 });
  }, []);
  return <div ref={ref} className={cn('h-full rounded-full bg-primary', className)} style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }} />;
}
