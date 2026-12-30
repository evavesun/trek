import userEvent from '@testing-library/user-event';
import { buildPlace } from '../../../tests/helpers/factories';
import { placeFormProps, seedPlaceFormStores } from '../../../tests/helpers/placeFormSetup';
import { render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import PlaceFormModal from './PlaceFormModal';

// CustomTimePicker as a plain text input, see TimePickerStub.
vi.mock('../shared/CustomTimePicker', async () => ({
  default: (await import('../../../tests/helpers/placeForm')).TimePickerStub,
}));

const defaultProps = placeFormProps;

beforeEach(() => {
  resetAllStores();
  seedPlaceFormStores();
});

it('accepts a pasted address in edit mode and sends it on update', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(<PlaceFormModal {...defaultProps} place={buildPlace({ name: 'Hotel', address: '' })} onSave={onSave} />);
  const field = screen.getByRole('textbox', { name: /^Address$/i });
  expect(document.querySelector('form input')).toBe(field);
  await user.click(field);
  const value = '\u5927\u962a\u5e02 1-2-3';
  await user.paste(value);
  await user.tab();
  expect(field).toHaveValue(value);
  await user.click(screen.getByRole('button', { name: /^Update$/i }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ address: value })));
});
