import './ui/styles.css';
import { Game } from './Game';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('Missing #game-canvas or #ui-root container');
  }

  const game = new Game(canvas, uiRoot);
  await game.init();
}

bootstrap().catch((err) => {
  console.error('Failed to initialize Shadow of the Maple:', err);
  const root = document.getElementById('ui-root');
  if (root) {
    root.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#121010;color:#f4a28c;padding:24px;font-family:monospace">Init Error: ${String(err)}</div>`;
  }
});
