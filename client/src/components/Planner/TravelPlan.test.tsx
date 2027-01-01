import { expect, it } from 'vitest';
import { calculateDay, mapsLink } from '../../utils/travelSchedule';
it('cascades stays and travel until a fixed departure', () => {
  const row = { arrival: '', departure: '', stay: '20', minutes: '35' };
  const result = calculateDay([{ ...row, arrival: '14:00' }, row, { ...row, departure: '17:00' }, row]);
  expect(result.map((x) => x.arrival)).toEqual(['14:00', '14:55', '15:50', '17:35']);
  expect(calculateDay([{ ...row, arrival: '23:55' }, row])[0].error).toBeTruthy();
  expect(
    calculateDay([
      { ...row, arrival: '14:00' },
      { ...row, arrival: '14:20' },
    ])[1].error
  ).toBeTruthy();
});
it('accepts maps links and rejects unrelated hosts', () => {
  expect(mapsLink('https://maps.app.goo.gl/abc')).toBeTruthy();
  expect(mapsLink('https://www.google.com.evil.test/maps')).toBe('');
});

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { useTripStore } from '../../store/tripStore';
import { persistPlan } from '../../sync/planPersistence';
import type { Assignment } from '../../types';
import { useTravelPlan } from './useTravelPlan';
// The editor waits for the signed-in persistence layer before it closes.
// Its real database interactions are covered in planPersistence and plan-storage.
vi.mock('../../sync/planPersistence', async (original) => ({
  ...(await original<typeof import('../../sync/planPersistence')>()),
  persistPlan: vi.fn().mockResolvedValue(undefined),
}));
it('retains bus travel time and reruns the schedule on reopen', async () => {
  const visits = [1, 2, 3].map((id) => ({
    id,
    order_index: id,
    place: { name: 'Stop ' + id, place_time: id === 1 ? '14:00' : null },
  })) as unknown as Assignment[];
  const previous = useTripStore.getState();
  const setTimes = vi.fn(
    async (
      _trip: number | string,
      _day: number,
      id: number,
      t: { place_time: string | null; end_time: string | null }
    ) => {
      const place = visits[id - 1].place;
      if (!place) throw new Error('Missing visit');
      Object.assign(place, t);
    }
  );
  useTripStore.setState({ assignments: { 44: visits }, setAssignmentTimes: setTimes });
  function Fixture() {
    const plan = useTravelPlan(9922, { 44: visits });
    return (
      <>
        <button onClick={plan.options(44, 1, 130 * 60)[1].onClick}>Bus</button>
        <button onClick={plan.options(44, 2, 600)[2].onClick}>Next</button>
        {plan.dialog}
      </>
    );
  }
  try {
    render(<Fixture />);
    fireEvent.click(screen.getByText('Bus'));
    const hours = screen.getByLabelText('預估車程（小時）');
    const minutes = screen.getByLabelText('預估車程（分鐘）');
    expect(hours).toHaveValue(2);
    expect(minutes).toHaveValue(10);
    fireEvent.change(screen.getByLabelText('固定出發'), { target: { value: '15:30' } });
    expect(screen.getByText(/抵達 17:40/)).toBeInTheDocument();
    fireEvent.change(hours, { target: { value: '1' } });
    fireEvent.change(minutes, { target: { value: '30' } });
    expect(screen.getByText(/抵達 17:00/)).toBeInTheDocument();
    fireEvent.change(hours, { target: { value: '' } });
    fireEvent.change(minutes, { target: { value: '' } });
    expect(screen.getByText(/抵達 待定/)).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText('停留（分鐘）')[0], { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('預估車程（分鐘）'), { target: { value: '35' } });
    expect(screen.queryByText(/Stop 3/)).toBeNull();
    fireEvent.change(screen.getByLabelText('交通備註'), { target: { value: '北出口' } });
    for (const j of [1, 2]) {
      fireEvent.click(screen.getByText('＋ 新增參考連結'));
      fireEvent.change(screen.getByLabelText('參考名稱 ' + j), { target: { value: '班次' + j } });
      fireEvent.change(screen.getByLabelText('參考網址 ' + j), { target: { value: 'https://example.org/' + j } });
    }
    fireEvent.click(screen.getByText('儲存此段'));
    await waitFor(() => expect(screen.queryByText('儲存此段')).toBeNull());
    expect(persistPlan).toHaveBeenCalledWith(9922, { day: 44, id: 1 });
    expect(setTimes).toHaveBeenCalledWith(9922, 44, 2, { place_time: '14:55', end_time: null });
    fireEvent.click(screen.getByText('Bus'));
    expect(screen.getByLabelText('交通備註')).toHaveValue('北出口');
    expect(screen.getByLabelText('參考名稱 2')).toHaveValue('班次2');
    fireEvent.click(screen.getByLabelText('移除參考連結 1'));
    expect(screen.getByLabelText('參考網址 1')).toHaveValue('https://example.org/2');
    expect(screen.getByLabelText('預估車程（分鐘）')).toHaveValue(35);
    fireEvent.change(screen.getByLabelText('預估車程（分鐘）'), { target: { value: '45' } });
    expect(screen.getByText(/抵達 15:05/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('取消'));
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByLabelText('交通備註')).toHaveValue('');
    expect(screen.queryByLabelText('參考名稱 1')).toBeNull();
    fireEvent.click(screen.getByText('儲存此段'));
    await waitFor(() => expect(screen.queryByText('儲存此段')).toBeNull());
    expect(setTimes).toHaveBeenCalledWith(9922, 44, 3, { place_time: '15:05', end_time: null });
    visits[2].order_index = 1.5;
    fireEvent.click(screen.getByText('Bus'));
    expect(screen.getByText(/下一站已變更/)).toHaveTextContent('Stop 2');
    expect(screen.getByLabelText('交通備註')).toHaveValue('北出口');
    expect(screen.getByLabelText('參考名稱 2')).toHaveValue('班次2');
    fireEvent.change(screen.getByLabelText('交通備註'), { target: { value: '新路線' } });
    fireEvent.click(screen.getByText('儲存此段'));
    await waitFor(() => expect(screen.queryByText('儲存此段')).toBeNull());
    visits[2].order_index = 3;
    fireEvent.click(screen.getByText('Bus'));
    expect(screen.getByLabelText('交通備註')).toHaveValue('北出口');
    expect(screen.queryByText(/下一站已變更/)).toBeNull();
  } finally {
    cleanup();
    useTripStore.setState(previous);
    Object.keys(localStorage)
      .filter((k) => k.endsWith(':9922:44'))
      .forEach((k) => localStorage.removeItem(k));
  }
});
