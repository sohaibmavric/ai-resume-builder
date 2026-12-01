import { fireEvent, render, screen } from '@testing-library/react';
import type { Proposal } from '@/lib/api/assistant-hooks';
import { ProposalCard } from './proposal-card';

const card = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'p1',
  type: 'add_skill',
  payload: { name: 'Kafka', category: 'tool' },
  origin: 'gap',
  status: 'pending',
  errorCode: null,
  sourceMessageIds: [],
  createdAt: '2026-01-01T00:00:00Z',
  decidedAt: null,
  ...over,
});

describe('ProposalCard (gap card)', () => {
  it('shows importance and the truthfulness line, with individual Approve / Reject', () => {
    const onDecide = vi.fn();
    render(<ProposalCard proposal={card()} importance="required" busy={false} onDecide={onDecide} />);
    expect(screen.getByText(/Required by this job/)).toBeTruthy();
    expect(screen.getByText(/Approve only if you've genuinely used it/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(onDecide).toHaveBeenCalledWith('reject');
    expect(screen.queryByText(/approve all/i)).toBeNull();
  });

  it('shows no gap hint on chat cards or decided cards', () => {
    const { rerender } = render(<ProposalCard proposal={card({ origin: 'chat' })} busy={false} onDecide={() => {}} />);
    expect(screen.queryByText(/genuinely used/)).toBeNull();
    rerender(<ProposalCard proposal={card({ status: 'applied' })} busy={false} onDecide={() => {}} />);
    expect(screen.queryByText(/genuinely used/)).toBeNull();
  });
});
