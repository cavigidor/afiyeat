// CP15.1: the shared building blocks of every add/edit screen (Universal Add, My Restaurants, personal
// lists, shared lists). One full-height screen: a fixed header with Cancel / title / Save that never
// scrolls away, a bounded body that scrolls only when it must (small phones, big text, keyboard open),
// and secondary editors (notes, photos, details, location) that open as subpages inside the same screen
// so nothing typed is lost. All state stays with the editor that uses these parts.
import { SlidingIndicator } from '@/components/motion/SlidingIndicator';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { enter } from '@/lib/motion/animate';
import { PageCtx } from './editorPages';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, CircleAlert, Minus, Plus, X } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';

export interface EditorPage { id: string; title: string; content: ReactNode }

interface EditorShellProps {
  open: boolean;
  /** Called only after Cancel is confirmed (or when nothing changed). */
  onClose: () => void;
  title: string;
  saveLabel?: string;
  /** Fuller name for screen readers (e.g. "Add to Books"). */
  saveAriaLabel?: string;
  onSave: () => void;
  saving?: boolean;
  /**
   * CP20: what the pending save is doing, shown in the editor itself. `progress` (0-1)
   * only when real progress is known (finished photo uploads); otherwise the bar is indeterminate.
   */
  savingStatus?: { label: string; progress?: number };
  saveDisabled?: boolean;
  /** Something was changed: leaving asks first. */
  dirty: boolean;
  /** The main screen. */
  children: ReactNode;
  /** Subpages, opened with useEditorPages().open(id). */
  pages?: EditorPage[];
  /** Shown above the main screen (errors, partial saves). */
  banner?: ReactNode;
  /** Replaces the main screen entirely (e.g. retrying only the part that didn't save). */
  takeover?: ReactNode;
  /** Accessible description. */
  description?: string;
  testId?: string;
  /** Optional control of which subpage is open (null = main screen), e.g. to show a field that needs fixing. */
  pageId?: string | null;
  onPageChange?: (id: string | null) => void;
}

export function EditorShell({ open, onClose, title, saveLabel = 'Save', saveAriaLabel, onSave, saving, savingStatus, saveDisabled, dirty, children, pages = [], banner, takeover, description, testId, pageId: pageProp, onPageChange }: EditorShellProps) {
  const [innerPage, setInnerPage] = useState<string | null>(null);
  const pageId = pageProp !== undefined ? pageProp : innerPage;
  const setPageId = (id: string | null) => { setInnerPage(id); onPageChange?.(id); };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const page = pages.find((p) => p.id === pageId) ?? null;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setPageId(null); }, [open]);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [pageId]);
  // CP23: a subpage pushes in from the right and Back returns from the left, inside the same editor (the
  // header, Save and anything typed stay exactly where they are).
  const lastPage = useRef(pageId);
  useLayoutEffect(() => {
    const was = lastPage.current;
    lastPage.current = pageId;
    if (was === pageId || !open) return;
    const back = pageId === null;
    enter(bodyRef.current, { transform: `translate3d(${back ? -16 : 16}px,0,0)`, opacity: 0.4 }, { duration: 'filter' });
  }, [pageId, open]);

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmLeave(true); else onClose();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) { if (page) setPageId(null); else requestClose(); } }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-motion-surface="editor-overlay" className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-motion-surface="editor"
          data-testid={testId ?? 'compact-editor'}
          aria-describedby={undefined}
          // The keyboard opens only when a field is tapped.
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus?.(); }}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 flex flex-col bg-background shadow-xl outline-none',
            // Full height on phones (dvh follows the keyboard on iOS), a centred card on larger screens.
            'h-[100dvh] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-[min(760px,92dvh)] sm:w-[480px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl',
            'data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-4 data-[state=open]:fade-in-0',
          )}
        >
          <header className="flex shrink-0 items-center gap-1 border-b px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
            {page ? (
              <button type="button" onClick={() => setPageId(null)} className="flex h-11 min-w-[72px] items-center gap-0.5 rounded-lg px-2 text-base font-medium text-primary active-press">
                <ChevronLeft className="h-5 w-5" />Back
              </button>
            ) : (
              <button type="button" onClick={requestClose} disabled={saving} className="h-11 min-w-[72px] rounded-lg px-2 text-left text-base text-muted-foreground disabled:opacity-50 active-press">
                Cancel
              </button>
            )}
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-center text-base font-semibold">{page ? page.title : title}</DialogPrimitive.Title>
            {description && <DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>}
            {page ? (
              <button type="button" onClick={() => setPageId(null)} className="h-11 min-w-[72px] rounded-lg px-2 text-right text-base font-semibold text-primary active-press">Done</button>
            ) : (
              <button type="button" onClick={onSave} disabled={saving || saveDisabled} data-testid="editor-save" aria-label={saveAriaLabel}
                className="inline-flex h-11 min-w-[72px] items-center justify-end gap-1.5 rounded-lg px-2 text-base font-semibold text-primary disabled:text-muted-foreground disabled:opacity-60 active-press">
                {saving ? 'Saving…' : saveLabel}
              </button>
            )}
          </header>
          {saving && !page && <SaveProgress status={savingStatus ?? { label: 'Saving…' }} />}
          <PageCtx.Provider value={{ open: setPageId, close: () => setPageId(null) }}>
            <div ref={bodyRef} data-editor-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              {page ? page.content : takeover ?? (<>{banner}{children}</>)}
            </div>
          </PageCtx.Provider>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>

      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>What you’ve entered here hasn’t been saved.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmLeave(false); onClose(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogPrimitive.Root>
  );
}

/** A small label above a control. */
export function FieldLabel({ children, htmlFor, id, trailing }: { children: ReactNode; htmlFor?: string; id?: string; trailing?: ReactNode }) {
  return (
    <div className="mb-1 flex min-h-[20px] items-center justify-between gap-2">
      {/* CP16: sentence-case labels, no tracking (no small capitals everywhere). */}
      <label htmlFor={htmlFor} id={id} className="type-label">{children}</label>
      {trailing}
    </div>
  );
}

export function EditorSection({ children, className, field }: { children: ReactNode; className?: string; field?: string }) {
  return <div className={cn('mb-3', className)} data-field={field}>{children}</div>;
}

/** Status: one tap, every option visible. Scrolls sideways when a list has many statuses. */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 no-scrollbar">
      <div className="flex min-w-full gap-1 rounded-lg bg-muted p-1" data-motion-segments="">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
            className={cn('h-11 min-w-[64px] flex-1 whitespace-nowrap rounded-lg px-3 text-[0.9375rem] font-medium transition-colors active-press',
              value === o.value ? 'bg-card text-primary font-semibold shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]' : 'text-muted-foreground')}>
            {o.label}
          </button>
        ))}
        <SlidingIndicator className="rounded-lg" />
      </div>
    </div>
  );
}

/** Categories as chips in one sideways-scrolling row. */
export function ChipPicker({ options, value, onChange, label }: { options: { id: string; name: string; icon?: string | null }[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 no-scrollbar">
      {options.map((o) => {
        const on = value.includes(o.id);
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => toggle(o.id)}
            className={cn('inline-flex h-11 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium transition-colors active-press',
              on ? 'border-primary bg-primary text-primary-foreground' : 'border-transparent bg-muted text-foreground')}>
            {o.icon && <span className="mr-1.5" aria-hidden>{o.icon}</span>}{o.name}
          </button>
        );
      })}
    </div>
  );
}

/** $ to $$$$. Tapping the selected level again clears it. */
export function PriceSegments({ value, onChange, labels }: { value: number | null; onChange: (v: number | null) => void; labels?: string[] }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Price" data-field="Price $">
      {[1, 2, 3, 4].map((level) => (
        <button key={level} type="button" role="radio" aria-checked={value === level}
          aria-label={`${'$'.repeat(level)}${labels ? ` (${labels[level - 1]})` : ''}${value === level ? ', tap to clear' : ''}`}
          onClick={() => onChange(value === level ? null : level)}
          className={cn('h-11 min-w-[44px] flex-1 rounded-lg border text-sm font-semibold tracking-tight transition-colors active-press',
            value != null && level <= value ? 'border-primary bg-primary text-primary-foreground' : 'bg-muted/40 text-muted-foreground')}>
          {'$'.repeat(level)}
        </button>
      ))}
    </div>
  );
}

/** A number with − / + (ratings). Empty until the first tap; "Clear" takes it back to empty. */
export function Stepper({ value, onChange, min, max, label, format, start, field }: { value: number | null; onChange: (v: number | null) => void; min: number; max: number; label: string; format?: (v: number) => string; start?: number; field?: string }) {
  const first = start ?? Math.round((min + max) / 2);
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="flex h-[46px] items-stretch overflow-hidden rounded-lg border bg-card" role="group" aria-label={label} data-field={field}>
      <button type="button" aria-label={`Lower ${label.toLowerCase()}`} disabled={value != null && value <= min}
        onClick={() => set(value == null ? first : value - 1)} className="flex w-11 shrink-0 items-center justify-center text-muted-foreground disabled:opacity-40 active-press">
        <Minus className="h-4 w-4" />
      </button>
      <button type="button" onClick={() => (value == null ? set(first) : onChange(null))} aria-live="polite"
        aria-label={value == null ? `${label}: not set. Tap to set` : `${label}: ${format ? format(value) : value}. Tap to clear`}
        className="min-w-0 flex-1 truncate text-sm font-semibold tabular-nums">
        {value == null ? <span className="font-normal text-muted-foreground">Rate</span> : format ? format(value) : value}
      </button>
      <button type="button" aria-label={`Raise ${label.toLowerCase()}`} disabled={value != null && value >= max}
        onClick={() => set(value == null ? first : value + 1)} className="flex w-11 shrink-0 items-center justify-center text-muted-foreground disabled:opacity-40 active-press">
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

/** A row that opens a subpage, showing a one-line summary of what's in it. */
export function SummaryRow({ icon, label, summary, onClick, empty = 'Add', testId, field }: { icon?: ReactNode; label: string; summary?: ReactNode; onClick: () => void; empty?: string; testId?: string; field?: string }) {
  const has = summary !== undefined && summary !== null && summary !== '';
  return (
    <button type="button" onClick={onClick} data-testid={testId} data-field={field}
      className="flex min-h-[48px] w-full items-center gap-3 border-b px-0.5 py-1.5 text-left last:border-b-0 active-press">
      {icon && <span className="flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground" aria-hidden>{icon}</span>}
      <span className="w-20 shrink-0 text-sm font-medium">{label}</span>
      <span className={cn('min-w-0 flex-1 truncate text-right text-sm', has ? 'text-foreground' : 'text-primary')}>{has ? summary : empty}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

export function SummaryGroup({ children }: { children: ReactNode }) {
  return <div className="mb-3 rounded-xl border bg-card px-3">{children}</div>;
}

/** An inline problem, with an optional action (Try again). */
export function EditorAlert({ tone = 'error', children, action }: { tone?: 'error' | 'warning' | 'info'; children: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={cn('mb-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm',
      tone === 'error' ? 'bg-destructive/10 text-destructive' : tone === 'warning' ? 'bg-[hsl(var(--warning-surface))]' : 'bg-muted')}>
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action && <button type="button" onClick={action.onClick} className="-my-1 h-8 shrink-0 rounded-md px-2 font-semibold underline-offset-2 hover:underline">{action.label}</button>}
    </div>
  );
}

/** A clear-text button inside a field. */
export function ClearButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground active-press">
      <X className="h-4 w-4" />
    </button>
  );
}


/** CP20A: the save's own progress line under the editor header (never ahead of what really happened). */
function SaveProgress({ status }: { status: { label: string; progress?: number } }) {
  const known = typeof status.progress === 'number';
  return (
    <div role="status" aria-live="polite" className="shrink-0 border-b px-4 py-1.5" data-testid="save-progress">
      <p className="type-caption">{status.label}</p>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted"
        {...(known ? { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(status.progress! * 100), 'aria-label': status.label } : {})}>
        {known ? (
          <div className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.round(status.progress! * 100)}%` }} />
        ) : (
          <div className="h-full w-1/3 rounded-full bg-primary/70 animate-indeterminate motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" data-indeterminate />
        )}
      </div>
    </div>
  );
}

/**
 * CP20: what an editor's save is doing, for EditorShell's status line. `photoProgress` goes to the save
 * or upload call; the status says "Uploading 2 of 4" only from what the uploader reports as finished
 * (attached or failed - never counted as uploaded), "Uploading photo…" for one, otherwise "Saving…".
 */
export function useSaveProgress() {
  const [upload, setUpload] = useState<{ finished: number; total: number } | null>(null);
  const photoProgress = useMemo(() => ({ onProgress: (finished: number, total: number) => setUpload({ finished, total }) }), []);
  const savingStatus: { label: string; progress?: number } | undefined = !upload || upload.finished >= upload.total ? undefined
    : upload.total > 1 ? { label: `Uploading ${upload.finished + 1} of ${upload.total}`, progress: upload.finished / upload.total }
    : { label: 'Uploading photo…' };
  return { photoProgress, savingStatus, resetProgress: () => setUpload(null) };
}
