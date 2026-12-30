import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  inserts: [] as Record<string, unknown>[],
  next: [] as ({ error: { code?: string; message?: string; hint?: string } | null; status?: number } | 'throw' | Promise<unknown>)[],
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        h.inserts.push({ table, ...row });
        const r = h.next.shift() ?? { error: null, status: 201 };
        if (r === 'throw') throw new Error('network');
        if (r instanceof Promise) return r;
        return r;
      },
    }),
  },
}));

import ShapeAfiyeat from '@/pages/ShapeAfiyeat';
import { feedbackPlatform, sendFeedback } from '@/lib/feedback';
import { resolveActiveTab } from '@/lib/navigation';

const renderPage = () => render(
  <MemoryRouter initialEntries={['/shape-afiyeat']}>
    <Routes>
      <Route path="/shape-afiyeat" element={<ShapeAfiyeat />} />
      <Route path="/profile" element={<p>Profile screen</p>} />
    </Routes>
  </MemoryRouter>,
);
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const submit = () => screen.getByRole('button', { name: /submit|sending/i });

beforeEach(() => { h.inserts.length = 0; h.next.length = 0; });

describe('Shape Afiyeat screen', () => {
  it('shows the subtitle, the three categories and their placeholders', () => {
    renderPage();
    expect(screen.getByText('Help us decide what to build next.')).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((x) => x.textContent)).toEqual(['Suggest a feature', 'Request a new list type', 'Report a bug']);
    expect(box().placeholder).toBe('What would make Afiyeat more useful for you?');
    fireEvent.click(radios[1]);
    expect(box().placeholder).toBe('What kind of list would you like to create?');
    fireEvent.click(radios[2]);
    expect(box().placeholder).toBe('What happened, and what did you expect to happen?');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
  });

  it('sends only category, message, version, platform and a request id, then thanks the person', async () => {
    renderPage();
    fireEvent.click(screen.getAllByRole('radio')[1]);
    type('  Video games please  ');
    fireEvent.click(submit());
    expect(await screen.findByText('Thanks for helping shape Afiyeat!')).toBeTruthy();
    expect(h.inserts).toHaveLength(1);
    const sent = h.inserts[0];
    expect(Object.keys(sent).sort()).toEqual(['app_version', 'category', 'client_request_id', 'message', 'platform', 'table']);
    expect(sent).toMatchObject({ table: 'feedback_submissions', category: 'list_type', message: 'Video games please', platform: 'web' });
    expect(sent.client_request_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('allows another submission afterwards, with a fresh request id', async () => {
    renderPage();
    type('First idea here');
    fireEvent.click(submit());
    fireEvent.click(await screen.findByRole('button', { name: 'Send something else' }));
    expect(box().value).toBe('');
    type('Second idea here');
    fireEvent.click(submit());
    await screen.findByText('Thanks for helping shape Afiyeat!');
    expect(h.inserts).toHaveLength(2);
    expect(h.inserts[0].client_request_id).not.toBe(h.inserts[1].client_request_id);
  });

  it('a double tap sends once', async () => {
    let release!: (v: unknown) => void;
    h.next.push(new Promise((res) => { release = res; }));
    renderPage();
    type('Dark mode please');
    fireEvent.click(submit());
    fireEvent.click(submit());
    fireEvent.submit(box().closest('form')!);
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { release({ error: null, status: 201 }); });
    await screen.findByText('Thanks for helping shape Afiyeat!');
    expect(h.inserts).toHaveLength(1);
  });

  it('a failed send keeps the text; retrying reuses the request id so the server stores it once', async () => {
    h.next.push('throw');
    renderPage();
    type('Import from Google Maps');
    fireEvent.click(submit());
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t send');
    expect(box().value).toBe('Import from Google Maps');
    h.next.push({ error: { code: '23505', message: 'This feedback was already received' } });
    fireEvent.click(submit());
    await screen.findByText('Thanks for helping shape Afiyeat!');
    expect(h.inserts[0].client_request_id).toBe(h.inserts[1].client_request_id);
  });

  it('explains the limit when the server refuses for sending too much', async () => {
    h.next.push({ error: { code: 'P0001', message: 'Too much feedback at once - please try again later', hint: 'feedback_rate_limited' } });
    renderPage();
    type('Yet another idea');
    fireEvent.click(submit());
    expect((await screen.findByRole('alert')).textContent).toContain('try again a bit later');
  });

  it('cannot submit empty or too-short text', () => {
    renderPage();
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    type('  hi ');
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    type('hey there');
    expect((submit() as HTMLButtonElement).disabled).toBe(false);
  });

  it('points people to in-place reporting for people and posts', () => {
    renderPage();
    fireEvent.click(screen.getAllByRole('radio')[2]);
    expect(screen.getByText('To report a person or post, use Report on it.')).toBeTruthy();
  });

  it('belongs to the Profile tab', () => {
    expect(resolveActiveTab('/shape-afiyeat')).toBe('/profile');
  });
});

describe('sendFeedback', () => {
  it('maps server answers', async () => {
    const base = { category: 'feature' as const, message: 'An idea', requestId: '00000000-0000-4000-8000-000000000001' };
    h.next.push({ error: { code: 'PGRST205', message: 'Could not find the table' }, status: 404 });
    expect(await sendFeedback(base)).toEqual({ status: 'unavailable' });
    h.next.push({ error: { code: '23514', message: 'check' } });
    expect(await sendFeedback(base)).toEqual({ status: 'invalid' });
    expect(await sendFeedback({ ...base, message: 'x'.repeat(2001) })).toEqual({ status: 'invalid' });
    h.next.push({ error: { code: '500', message: 'boom' } });
    expect(await sendFeedback(base)).toEqual({ status: 'failed' });
  });
  it('reports the platform without device details', () => {
    expect(feedbackPlatform()).toBe('web');
  });
});

