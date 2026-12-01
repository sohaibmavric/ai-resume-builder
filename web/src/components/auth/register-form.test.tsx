import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/errors';
import { RegisterForm } from './register-form';

async function fill(email: string, password: string, confirm: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.type(screen.getByLabelText('Confirm password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('RegisterForm', () => {
  it('validates email, length and matching passwords before calling the API', async () => {
    const onSubmit = vi.fn();
    render(<RegisterForm onSubmit={onSubmit} />);
    await fill('not-an-email', 'short', 'different');
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Use at least 10 characters')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits valid input', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<RegisterForm onSubmit={onSubmit} />);
    await fill('me@example.com', 'correct-horse-battery', 'correct-horse-battery');
    expect(onSubmit).toHaveBeenCalledWith('me@example.com', 'correct-horse-battery');
  });

  it('shows a 409 as an email field error', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new ApiError(409, 'CONFLICT', 'Email is already registered'));
    render(<RegisterForm onSubmit={onSubmit} />);
    await fill('me@example.com', 'correct-horse-battery', 'correct-horse-battery');
    expect(await screen.findByText('An account with this email already exists')).toBeInTheDocument();
  });

  it('shows a friendly message on 429', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new ApiError(429, 'RATE_LIMITED', 'Too Many Requests'));
    render(<RegisterForm onSubmit={onSubmit} />);
    await fill('me@example.com', 'correct-horse-battery', 'correct-horse-battery');
    expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
  });
});
