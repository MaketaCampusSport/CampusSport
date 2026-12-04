import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { AVATAR_MAX_BYTES } from '@/lib/image';
import { AvatarPicker } from './AvatarPicker';

const png = (size = 10) => new File([new Uint8Array(size)], 'poza.png', { type: 'image/png' });

afterEach(() => vi.restoreAllMocks());

describe('AvatarPicker', () => {
  it('fără fotografie: „Adaugă fotografie” și niciun buton de ștergere', () => {
    render(<AvatarPicker name="Ion Popescu" onPick={vi.fn()} onRemove={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Adaugă fotografie' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Șterge fotografia' })).not.toBeInTheDocument();
  });

  it('cu fotografie: „Schimbă fotografia” și ștergerea, doar dacă există onRemove', async () => {
    const onRemove = vi.fn();
    const { rerender } = render(<AvatarPicker name="Ion" src="data:image/png;base64,x" onPick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Schimbă fotografia' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Șterge fotografia' })).not.toBeInTheDocument();

    rerender(<AvatarPicker name="Ion" src="data:image/png;base64,x" onPick={vi.fn()} onRemove={onRemove} />);
    await userEvent.click(screen.getByRole('button', { name: 'Șterge fotografia' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('trimite imaginea pregătită și golește câmpul, ca aceeași fotografie să poată fi aleasă din nou', async () => {
    const onPick = vi.fn();
    render(<AvatarPicker name="Ion" onPick={onPick} />);
    const input = screen.getByLabelText<HTMLInputElement>('Adaugă fotografie');
    const file = png();
    await userEvent.upload(input, file);
    // jsdom nu poate desena, deci prepareAvatar întoarce originalul mic.
    await vi.waitFor(() => expect(onPick).toHaveBeenCalledWith(file));
    expect(input.value).toBe('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un tip nepermis afișează eroarea și nu trimite nimic', async () => {
    const onPick = vi.fn();
    render(<AvatarPicker name="Ion" onPick={onPick} />);
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(screen.getByLabelText('Adaugă fotografie'), new File(['x'], 'anim.gif', { type: 'image/gif' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Alege o imagine JPEG, PNG sau WebP.');
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Adaugă fotografie' })).toHaveAttribute('aria-describedby');
  });

  it('o imagine prea mare afișează eroarea de mărime', async () => {
    render(<AvatarPicker name="Ion" onPick={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Adaugă fotografie'), png(AVATAR_MAX_BYTES + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent('Imaginea este prea mare (cel mult 2 MB).');
  });

  it('eroarea serverului apare doar când nu există una locală', async () => {
    render(<AvatarPicker name="Ion" onPick={vi.fn()} error="Serverul a refuzat imaginea." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Serverul a refuzat imaginea.');
    await userEvent.upload(screen.getByLabelText('Adaugă fotografie'), png(AVATAR_MAX_BYTES + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent('cel mult 2 MB');
  });

  it('cât timp se încarcă, butoanele sunt dezactivate', () => {
    render(<AvatarPicker name="Ion" src="data:image/png;base64,x" onPick={vi.fn()} onRemove={vi.fn()} busy />);
    expect(screen.getByRole('button', { name: /Schimbă fotografia/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Șterge fotografia' })).toBeDisabled();
  });
});
