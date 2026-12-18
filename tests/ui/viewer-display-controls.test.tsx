// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { ViewerControls } from '@/viewer/ViewerControls';
import { useAppStore } from '@/state/store';
import { useViewerState } from '@/viewer/view-state';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAppStore.getState().createProject('display-controls', 'solid');
  useAppStore.getState().setViewMode('shaded');
  if (!useAppStore.getState().showGrid) useAppStore.getState().toggleGrid();
  if (!useAppStore.getState().showAxes) useAppStore.getState().toggleAxes();
  useViewerState.getState().set({ focus: null, showMaterials: false });
});

afterEach(cleanup);

describe('ViewerControls display mode, grid, and axes toggles', () => {
  it('switches between shaded, wireframe, and transparent display modes without polluting undo history', () => {
    render(<ViewerControls />);
    const shaded = screen.getByRole('button', { name: 'Shaded' });
    const wireframe = screen.getByRole('button', { name: 'Wireframe' });
    const transparent = screen.getByRole('button', { name: 'Transparent' });

    expect(shaded.getAttribute('aria-pressed')).toBe('true');
    expect(wireframe.getAttribute('aria-pressed')).toBe('false');
    expect(transparent.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(wireframe);
    expect(useAppStore.getState().viewMode).toBe('wireframe');
    expect(wireframe.getAttribute('aria-pressed')).toBe('true');
    expect(shaded.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(transparent);
    expect(useAppStore.getState().viewMode).toBe('transparent');
    expect(transparent.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(shaded);
    expect(useAppStore.getState().viewMode).toBe('shaded');
    expect(shaded.getAttribute('aria-pressed')).toBe('true');
    expect(useAppStore.getState().canUndo).toBe(false);
  });

  it('toggles grid and axes visibility off and back on without polluting undo history', () => {
    render(<ViewerControls />);
    expect(screen.getByRole('group', { name: 'Overlays' })).toBeTruthy();
    const grid = screen.getByLabelText('Grid') as HTMLInputElement;
    const axes = screen.getByLabelText('Axes') as HTMLInputElement;

    expect(grid.checked).toBe(true);
    expect(axes.checked).toBe(true);

    fireEvent.click(grid);
    expect(useAppStore.getState().showGrid).toBe(false);
    expect(grid.checked).toBe(false);

    fireEvent.click(axes);
    expect(useAppStore.getState().showAxes).toBe(false);
    expect(axes.checked).toBe(false);

    fireEvent.click(grid);
    expect(useAppStore.getState().showGrid).toBe(true);
    expect(grid.checked).toBe(true);

    fireEvent.click(axes);
    expect(useAppStore.getState().showAxes).toBe(true);
    expect(axes.checked).toBe(true);
    expect(useAppStore.getState().canUndo).toBe(false);
  });

  it('renders localized Japanese labels for display controls and overlays', async () => {
    await i18n.changeLanguage('ja');
    render(<ViewerControls />);
    expect(screen.getByRole('group', { name: '表示モード' })).toBeTruthy();
    expect(screen.getByRole('group', { name: '補助表示' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'シェーディング' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ワイヤフレーム' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '半透明' })).toBeTruthy();
    expect(screen.getByLabelText('グリッド')).toBeTruthy();
    expect(screen.getByLabelText('座標軸')).toBeTruthy();
  });
});
