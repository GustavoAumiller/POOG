export const GameState = {
    isPaused: true,
    isGameOver: false,
};

/**
 * As velocidades (speed) de jogador e inimigos foram calibradas em "unidades por quadro a 60 FPS".
 * Esta função converte o delta time real (ms) num fator: 1 a 60 FPS, 0.5 a 120 FPS, 2 a 30 FPS.
 * O delta é limitado a 100 ms para evitar saltos ao voltar de outra aba.
 */
export function frameScale(deltaMs: number): number {
    return Math.min(Math.max(deltaMs, 0), 100) / (1000 / 60);
}
