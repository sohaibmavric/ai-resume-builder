import { fireEvent, render, screen } from '@testing-library/react';
import type { RecommendationView } from '@/lib/api/resume-recommendations';
import { RecommendationRow } from './recommendation-row';

const view = (over: Partial<RecommendationView> = {}): RecommendationView => ({
  id: 'r1',
  key: 'r1',
  kind: 'rewrite',
  severity: 'high',
  message: 'Lead the summary with the role’s strongest matching keywords using only what your profile already says.',
  section: 'summary',
  action: 'apply',
  applied: false,
  canApply: true,
  ...over,
});

const props = { applying: false, disabled: false, undoable: false, onApply: vi.fn(), onAssistant: vi.fn(), onUndo: vi.fn() };

describe('RecommendationRow', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rewrite: shows severity, a one-line summary and an Apply button that expands for the full text', () => {
    render(<RecommendationRow {...props} rec={view()} />);
    expect(screen.getByText('High')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Apply:/ }));
    expect(props.onApply).toHaveBeenCalledOnce();
    const summary = screen.getByRole('button', { name: /Lead the summary/, expanded: false });
    fireEvent.click(summary);
    expect(screen.getByRole('button', { name: /using only what your profile already says\.$/, expanded: true })).toBeTruthy();
    expect(screen.getByText(/only rephrases or reorders/)).toBeTruthy();
  });

  it('needs_input: offers "Tell the assistant" and never Apply', () => {
    render(<RecommendationRow {...props} rec={view({ kind: 'needs_input', action: 'assistant', canApply: false, section: 'skills' })} />);
    expect(screen.queryByRole('button', { name: /^Apply:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Tell the assistant:/ }));
    expect(props.onAssistant).toHaveBeenCalledOnce();
  });

  it('applied: shows Applied ✓ with Undo only when undoable', () => {
    const { rerender } = render(<RecommendationRow {...props} rec={view({ applied: true })} undoable />);
    expect(screen.getByText('Applied ✓')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(props.onUndo).toHaveBeenCalledOnce();
    rerender(<RecommendationRow {...props} rec={view({ applied: true })} undoable={false} />);
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Apply:/ })).toBeNull();
  });

  it('shows the guardrail outcome and disables actions while another job runs', () => {
    render(<RecommendationRow {...props} disabled rec={view()} outcome={{ state: 'blocked', message: "Couldn't apply without inventing facts. Your resume is unchanged." }} />);
    expect(screen.getByRole('status').textContent).toContain("Couldn't apply without inventing facts");
    expect((screen.getByRole('button', { name: /^Apply:/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a recommendation without an id (old payload) falls back to the assistant action', () => {
    render(<RecommendationRow {...props} rec={view({ id: undefined, kind: undefined, canApply: false })} />);
    expect(screen.getByRole('button', { name: /^Tell the assistant:/ })).toBeTruthy();
  });
});
