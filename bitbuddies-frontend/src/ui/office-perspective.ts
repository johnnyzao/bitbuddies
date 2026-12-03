import type { UiContext } from './context';

type CameraAction = Parameters<UiContext['camera']>[0];
type PerspectivePorts = {
  cancelFocus(): void;
  overview(): void;
  zoom(factor: number): void;
  replayOpen(): boolean;
  terminalOpen(): boolean;
  closeLiveTerminal(): void;
  toggleReplay(): void;
};

const zoomFactors = { zoomIn: 5 / 4, zoomOut: 4 / 5 };

export function officePerspective(ports: PerspectivePorts) {
  return {
    apply(action: CameraAction) {
      ports.cancelFocus();
      if (action === 'overview') ports.overview();
      else ports.zoom(zoomFactors[action]);
    },
    toggleReplay() {
      const leaving = ports.replayOpen();
      if (!leaving && ports.terminalOpen()) ports.closeLiveTerminal();
      ports.toggleReplay();
    },
    replayOpen: ports.replayOpen,
  };
}
