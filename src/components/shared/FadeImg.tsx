import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * CP20: a photo that fades in over ~180 ms once it has actually loaded. Until then it's transparent, so
 * the space its container reserves shows that container's neutral background - no spinner. No fade
 * under Reduce Motion. Errors are left to the caller's own onError / fallback handling.
 */
export function FadeImg({ className, onLoad, src, alt = '', ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);

  // A new photo fades in again; one the browser already has (cached) shows at once.
  useEffect(() => {
    setLoaded(!!ref.current?.complete && (ref.current?.naturalWidth ?? 0) > 0);
  }, [src]);

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      {...props}
      onLoad={(e) => { setLoaded(true); onLoad?.(e); }}
      data-loaded={loaded ? 'true' : 'false'}
      className={cn(
        'transition-opacity duration-[180ms] ease-out motion-reduce:transition-none',
        loaded ? 'opacity-100' : 'opacity-0',
        className,
      )}
    />
  );
}
