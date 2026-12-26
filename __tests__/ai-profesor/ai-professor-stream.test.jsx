// @vitest-environment happy-dom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Professor from '@/app/ai-profesor/page.js?lang.jsx';
const state = vi.hoisted(() => ({ user: { id: 'a' } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/lib/hooks/usePageTracking', () => ({ usePageTracking: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({
  from(table) {
    const query = {
      select: () => query, order: () => query, limit: () => query, eq: () => query,
      single: async () => ({ data: table === 'profiles' ? { plan_type: 'pro' } : null }),
    };
    return query;
  },
}) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const event = text => `data: ${JSON.stringify({ type: 'content_block_delta', delta: { text } })}\n\n`;

// Odgovor se reže na svakom bajtu: usred slova i usred retka. Zadnji redak nema novi red.
it('keeps letters and event lines split between response chunks', async () => {
  const bytes = new TextEncoder().encode(event('Čaša, ćup, šuma, ') + event('žir i đak.').trimEnd());
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i++) controller.enqueue(bytes.slice(i, i + 1));
      controller.close();
    },
  });
  vi.stubGlobal('fetch', vi.fn(async url => url === '/api/ai/usage'
    ? { ok: true, json: async () => ({ budgetMicroUsd: 100, usedMicroUsd: 0 }) }
    : { ok: true, body }));

  const view = render(<Professor />);
  await waitFor(() => expect(view.container.textContent).toContain('Ja sam tvoj AI Profesor'));
  const input = view.container.querySelector('textarea');
  fireEvent.change(input, { target: { value: 'Pitanje' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText('Čaša, ćup, šuma, žir i đak.', {}, { timeout: 4000 })).toBeTruthy();
});
