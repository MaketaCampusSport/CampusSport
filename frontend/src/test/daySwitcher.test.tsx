import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { DaySwitcher } from '@/features/admin/dashboard/DaySwitcher';

function Panel() {
  const [day, setDay] = useState('2026-12-31');
  return <DaySwitcher value={day} onChange={setDay} />;
}

describe('Ziua din Panou', () => {
  const proto = HTMLInputElement.prototype;
  const original = proto.showPicker;
  afterEach(() => {
    proto.showPicker = original;
  });

  it('săgețile, calendarul și „Azi”', async () => {
    const user = userEvent.setup();
    const showPicker = vi.fn();
    proto.showPicker = showPicker;
    render(<Panel />);
    await user.dblClick(screen.getByRole('button', { name: 'Ziua următoare' }));
    expect(screen.getByRole('button', { name: /Sâmbătă, 2 ianuarie 2027/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /2 ianuarie 2027/ }));
    expect(showPicker).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByLabelText('Alege ziua din calendar'), { target: { value: '2027-03-20' } });
    expect(screen.getByRole('button', { name: /20 martie 2027/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Azi' }));
    expect(screen.queryByRole('button', { name: 'Azi' })).not.toBeInTheDocument();
  });
});
