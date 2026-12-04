import type { Upgrade } from "../entities/upgrade";
import { WEAPONS } from "../entities/guns";
import { modelPreview } from "./modelPreview";
import type { BossHealth, BossReward } from "../entities/boss";

/**
 * Interface do jogo em HTML/CSS sobre o canvas: HUD (vida, nível, XP, tempo)
 * e telas de início, pausa, escolha de upgrade e fim de jogo.
 * Cores seguem a arena: metal escuro, amarelo de alerta e ciano de luz.
 */

export interface HudData {
    hp: number;
    maxHp: number;
    level: number;
    xp: number;
    xpToNext: number;
    time: string;
}

export interface RunSummary {
    time: string;
    level: number;
    xp: number;
}

const STYLE_ID = "sa-ui-style";

const CSS = `
.sa-root {
    --bg: #070b12;
    --panel: rgba(12, 18, 28, 0.88);
    --line: rgba(120, 190, 215, 0.22);
    --yellow: #e8b923;
    --cyan: #51e5ef;
    --red: #e8584d;
    --green: #6bdc7a;
    --text: #e9f1f6;
    --muted: #8fa3b3;
    position: fixed;
    inset: 0;
    z-index: 9990;
    pointer-events: none;
    color: var(--text);
    font-family: "Bahnschrift", "Segoe UI", system-ui, sans-serif;
    user-select: none;
}
.sa-root * { box-sizing: border-box; }
.sa-root [hidden] { display: none !important; }

/* ---------- HUD ---------- */
.sa-timer {
    position: absolute;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 0.08em;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 2px 8px #000;
}
.sa-boss {
    position: absolute;
    top: 58px;
    left: 50%;
    transform: translateX(-50%);
    width: min(560px, calc(100vw - 32px));
    padding: 10px 14px;
    background: var(--panel);
    border: 1px solid var(--red);
}
.sa-boss .sa-bar { height: 14px; margin: 8px 0 0; }
.sa-boss-fill { background: var(--red); }
.sa-boss-warning { text-align: center; color: var(--yellow); letter-spacing: 0.06em; }
.sa-panel {
    position: absolute;
    left: 16px;
    bottom: 16px;
    width: min(300px, calc(100vw - 32px));
    padding: 12px 14px 14px;
    background: var(--panel);
    border: 1px solid var(--line);
    clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px));
}
.sa-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; }
.sa-label { color: var(--muted); letter-spacing: 0.12em; text-transform: uppercase; font-size: 11px; }
.sa-value { font-variant-numeric: tabular-nums; font-weight: 700; }
.sa-bar { height: 10px; margin: 6px 0 10px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
.sa-fill { height: 100%; width: 100%; transition: width 0.2s ease, background-color 0.2s ease; }
.sa-hint {
    position: absolute;
    right: 16px;
    bottom: 16px;
    font-size: 12px;
    color: var(--muted);
}
kbd {
    font-family: inherit;
    padding: 1px 6px;
    border: 1px solid var(--line);
    border-radius: 3px;
    color: var(--text);
}

/* ---------- Telas ---------- */
.sa-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
    overflow-y: auto;
    pointer-events: auto;
    background: radial-gradient(ellipse at center, rgba(8, 12, 20, 0.80), rgba(4, 6, 10, 0.96));
    animation: sa-fade 0.25s ease;
}
@keyframes sa-fade { from { opacity: 0; } to { opacity: 1; } }
.sa-modal { width: 100%; max-width: 1000px; text-align: center; }
.sa-kicker { font-size: 12px; letter-spacing: 0.3em; text-transform: uppercase; color: var(--cyan); }
.sa-title {
    margin: 6px 0 0;
    font-size: clamp(2.2rem, 6vw, 4rem);
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    line-height: 1.05;
}
.sa-title.danger { color: var(--red); }
.sa-stripe {
    height: 8px;
    width: min(320px, 80%);
    margin: 14px auto 22px;
    background: repeating-linear-gradient(-45deg, var(--yellow) 0 12px, #14141a 12px 24px);
}
.sa-sub { color: var(--muted); margin: 0 0 20px; font-size: 1rem; }
.sa-btn {
    padding: 14px 40px;
    font: inherit;
    font-size: 1.05rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #12151c;
    background: var(--yellow);
    border: 0;
    cursor: pointer;
    clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
    transition: filter 0.15s, transform 0.15s;
}
.sa-btn:hover, .sa-btn:focus-visible { filter: brightness(1.1); transform: translateY(-2px); outline: none; }
.sa-help { margin-top: 26px; color: var(--muted); font-size: 0.92rem; line-height: 1.9; }

.sa-stats { display: flex; flex-wrap: wrap; gap: 28px; justify-content: center; margin: 4px 0 30px; }
.sa-stat b { display: block; font-size: 2rem; font-variant-numeric: tabular-nums; }
.sa-stat span { color: var(--muted); font-size: 0.75rem; letter-spacing: 0.14em; text-transform: uppercase; }

/* ---------- Cartas de upgrade ---------- */
.sa-cards {
    display: grid;
    grid-template-columns: repeat(var(--card-columns, 4), minmax(0, 1fr));
    gap: 14px;
    margin-top: 4px;
}
@media (max-width: 860px) { .sa-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 480px) { .sa-cards { grid-template-columns: minmax(0, 1fr); } }
.sa-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 180px;
    padding: 20px 16px 16px;
    text-align: left;
    font: inherit;
    color: var(--text);
    background: var(--panel);
    border: 1px solid var(--line);
    border-top: 3px solid var(--accent);
    cursor: pointer;
    transition: transform 0.15s, background-color 0.15s, border-color 0.15s;
}
.sa-card:hover, .sa-card:focus-visible {
    transform: translateY(-4px);
    background: rgba(22, 32, 46, 0.96);
    border-color: var(--accent);
    outline: none;
}
.sa-card .key {
    position: absolute;
    top: 10px;
    right: 12px;
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    font-size: 12px;
    color: var(--muted);
    border: 1px solid var(--line);
}
.sa-card .tag {
    font-size: 11px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--accent);
}
.sa-card .name { font-size: 1.1rem; font-weight: 700; line-height: 1.25; padding-right: 26px; }
.sa-card .desc { font-size: 0.92rem; line-height: 1.35; color: var(--muted); }
.sa-card .thumb { width: 100%; height: 96px; object-fit: contain; margin: 2px 0 4px; pointer-events: none; }

`;

function injectStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
}

/** Cor de destaque de um upgrade: ciano para o jogador, cor da arma para as armas. */
function accentFor(upgrade: Upgrade): string {
    if (!upgrade.weaponId) return "#51e5ef";
    const c = WEAPONS[upgrade.weaponId]?.color;
    if (!c) return "#e8b923";
    const r = Math.round(c.r * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255);
    // Armas muito escuras (ex.: metralhadora preta) ficariam invisíveis no painel.
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luminance < 60 ? "#9fb0bf" : `rgb(${r}, ${g}, ${b})`;
}

function tagFor(upgrade: Upgrade): string {
    if (!upgrade.weaponId) return upgrade.iconModel === "icon_life" ? "Jogador · Vida" : "Jogador · Movimento";
    return WEAPONS[upgrade.weaponId]?.label ?? upgrade.weaponId;
}

/** Miniatura 3D do upgrade: a da arma, ou o ícone de vida/velocidade. */
function iconFor(upgrade: Upgrade): string {
    const modelId = upgrade.weaponId ?? upgrade.iconModel;
    if (!modelId) return "";
    // A imagem é preenchida depois, quando a miniatura estiver pronta (ver showUpgrades).
    return `<img class="thumb" data-model="${escapeHtml(modelId)}" alt="">`;
}

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (ch) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch] as string));
}

export class GameUI {
    private readonly root: HTMLDivElement;
    private readonly timerEl: HTMLDivElement;
    private readonly hpLabel: HTMLSpanElement;
    private readonly hpFill: HTMLDivElement;
    private readonly levelEl: HTMLSpanElement;
    private readonly xpLabel: HTMLSpanElement;
    private readonly xpFill: HTMLDivElement;
    private readonly bossEl: HTMLDivElement;
    private readonly bossName: HTMLSpanElement;
    private readonly bossHp: HTMLSpanElement;
    private readonly bossFill: HTMLDivElement;
    private readonly bossWarning: HTMLDivElement;
    private lastBossState = "";
    private overlay: HTMLDivElement | null = null;
    private keyHandler: ((e: KeyboardEvent) => void) | null = null;

    public constructor() {
        injectStyle();

        this.root = document.createElement("div");
        this.root.className = "sa-root";
        this.root.innerHTML = `
            <div class="sa-hud">
                <div class="sa-timer">00:00</div>
                <div class="sa-boss" hidden>
                    <div class="sa-row">
                        <span class="sa-value sa-boss-name"></span>
                        <span class="sa-value sa-boss-hp"></span>
                    </div>
                    <div class="sa-bar" role="progressbar" aria-label="Vida do boss" aria-valuemin="0">
                        <div class="sa-fill sa-boss-fill"></div>
                    </div>
                </div>
                <div class="sa-boss sa-boss-warning" role="status" hidden></div>
                <div class="sa-panel">
                    <div class="sa-row">
                        <span class="sa-label">Vida</span>
                        <span class="sa-value sa-hp-label">0 / 0</span>
                    </div>
                    <div class="sa-bar"><div class="sa-fill sa-hp-fill"></div></div>
                    <div class="sa-row">
                        <span class="sa-label">Nível <span class="sa-level">1</span></span>
                        <span class="sa-value sa-xp-label">0 / 0 XP</span>
                    </div>
                    <div class="sa-bar"><div class="sa-fill sa-xp-fill" style="background:#51e5ef"></div></div>
                </div>
                <div class="sa-hint"><kbd>Esc</kbd> pausar</div>
            </div>
        `;
        document.body.appendChild(this.root);

        this.timerEl = this.root.querySelector(".sa-timer") as HTMLDivElement;
        this.hpLabel = this.root.querySelector(".sa-hp-label") as HTMLSpanElement;
        this.hpFill = this.root.querySelector(".sa-hp-fill") as HTMLDivElement;
        this.levelEl = this.root.querySelector(".sa-level") as HTMLSpanElement;
        this.xpLabel = this.root.querySelector(".sa-xp-label") as HTMLSpanElement;
        this.xpFill = this.root.querySelector(".sa-xp-fill") as HTMLDivElement;
        this.bossEl = this.root.querySelector(".sa-boss") as HTMLDivElement;
        this.bossName = this.root.querySelector(".sa-boss-name") as HTMLSpanElement;
        this.bossHp = this.root.querySelector(".sa-boss-hp") as HTMLSpanElement;
        this.bossFill = this.root.querySelector(".sa-boss-fill") as HTMLDivElement;
        this.bossWarning = this.root.querySelector(".sa-boss-warning") as HTMLDivElement;
    }

    // ------------------------------------------------------------------
    // HUD
    // ------------------------------------------------------------------

    public setHud(data: HudData): void {
        this.timerEl.textContent = data.time;
        this.levelEl.textContent = String(data.level);

        const hpPct = Math.max(0, Math.min(1, data.hp / data.maxHp));
        this.hpLabel.textContent = `${Math.max(0, Math.ceil(data.hp))} / ${data.maxHp}`;
        this.hpFill.style.width = `${hpPct * 100}%`;
        this.hpFill.style.backgroundColor =
            hpPct > 0.6 ? "var(--green)" : hpPct > 0.3 ? "var(--yellow)" : "var(--red)";

        const xpPct = Math.max(0, Math.min(1, data.xp / data.xpToNext));
        this.xpLabel.textContent = `${Math.floor(data.xp)} / ${data.xpToNext} XP`;
        this.xpFill.style.width = `${xpPct * 100}%`;
    }

    public setBoss(boss: BossHealth | null, warningLevel: number | null): void {
        const key = boss ? `${boss.kind}:${boss.level}:${boss.hp}:${boss.maxHp}` : `warning:${warningLevel}`;
        if (key === this.lastBossState) return;
        this.lastBossState = key;
        this.bossEl.hidden = !boss;
        this.bossWarning.hidden = !!boss || warningLevel === null;
        if (boss) {
            const names = { slime: "Slime", goblin: "Goblin", orc: "Orc" };
            const hp = Math.max(0, Math.min(boss.maxHp, Math.ceil(boss.hp)));
            this.bossName.textContent = `Boss — ${names[boss.kind]} · Nível ${boss.level}`;
            this.bossHp.textContent = `${hp} / ${boss.maxHp}`;
            this.bossFill.style.width = `${Math.max(0, Math.min(1, boss.hp / boss.maxHp)) * 100}%`;
            const bar = this.bossFill.parentElement!;
            bar.setAttribute("aria-valuemax", String(boss.maxHp));
            bar.setAttribute("aria-valuenow", String(hp));
        } else if (warningLevel !== null) {
            this.bossWarning.textContent = `Boss se aproximando · Nível ${warningLevel}`;
        }
    }

    // ------------------------------------------------------------------
    // Telas
    // ------------------------------------------------------------------

    public showStart(onStart: () => void): void {
        // Gera as miniaturas das armas já na tela inicial, para os cards não ficarem vazios.
        for (const id of [...Object.keys(WEAPONS), "icon_life", "icon_speed"]) void modelPreview(id);

        this.openOverlay(`
            <div class="sa-modal">
                <div class="sa-kicker">Sobreviva</div>
                <h1 class="sa-title">Survival Arena</h1>
                <div class="sa-stripe"></div>
                <p class="sa-sub">Aguente o máximo que conseguir e fique mais forte a cada nível.</p>
                <button class="sa-btn" data-action="start">Iniciar</button>
                ${this.controlsHelp()}
            </div>
        `);
        this.bindClick("[data-action='start']", onStart);
    }

    public showPause(onResume: () => void): void {
        this.openOverlay(`
            <div class="sa-modal">
                <div class="sa-kicker">Pausado</div>
                <h1 class="sa-title">Pausa</h1>
                <div class="sa-stripe"></div>
                <button class="sa-btn" data-action="resume">Continuar</button>
                ${this.controlsHelp()}
            </div>
        `);
        this.bindClick("[data-action='resume']", onResume);
    }

    /** Mostra as opções de um nível. Clique ou teclas 1 a 4 escolhem. */
    public showUpgrades(level: number, choices: Upgrade[], onPick: (upgrade: Upgrade) => void): void {
        this.showUpgradeCards(choices, onPick, `Nível ${level}`, "Escolha um upgrade");
    }

    public showBossReward(reward: BossReward, choices: Upgrade[], onPick: (upgrade: Upgrade) => void): void {
        this.showUpgradeCards(choices, onPick,
            `Boss do nível ${reward.level} derrotado`, "Escolha sua recompensa",
            `+${reward.xp} XP · +${reward.healed} de vida. Escolha um bônus extra; os upgrades de nível vêm a seguir.`);
    }

    private showUpgradeCards(
        choices: Upgrade[], onPick: (upgrade: Upgrade) => void,
        kicker: string, title: string, description?: string,
    ): void {
        const cards = choices.map((u, i) => `
            <button class="sa-card" data-index="${i}" style="--accent:${accentFor(u)}">
                <span class="key">${i + 1}</span>
                ${iconFor(u)}
                <span class="tag">${escapeHtml(tagFor(u))}</span>
                <span class="name">${escapeHtml(u.label)}</span>
                <span class="desc">${escapeHtml(u.description)}</span>
            </button>
        `).join("");

        this.openOverlay(`
            <div class="sa-modal">
                <div class="sa-kicker">${escapeHtml(kicker)}</div>
                <h1 class="sa-title">${escapeHtml(title)}</h1>
                <div class="sa-stripe"></div>
                ${description ? `<p class="sa-sub">${escapeHtml(description)}</p>` : ""}
                <div class="sa-cards" style="--card-columns:${choices.length}">${cards}</div>
                <p class="sa-help">Clique ou pressione <kbd>1</kbd> a <kbd>${choices.length}</kbd></p>
            </div>
        `);

        // Preenche as miniaturas quando ficarem prontas (normalmente já estão, geradas no início).
        const overlay = this.overlay;
        overlay?.querySelectorAll<HTMLImageElement>("img.thumb[data-model]").forEach((img) => {
            const modelId = img.dataset.model ?? "";
            void modelPreview(modelId).then((src) => {
                if (src && img.isConnected && this.overlay === overlay) img.src = src;
            });
        });

        let picked = false;
        const pick = (index: number) => {
            if (picked || this.overlay !== overlay) return;
            const upgrade = choices[index];
            if (upgrade) {
                picked = true;
                onPick(upgrade);
            }
        };

        this.overlay?.querySelectorAll<HTMLButtonElement>(".sa-card").forEach((card) => {
            card.addEventListener("click", () => pick(Number(card.dataset.index)));
        });

        // Atalhos de teclado: 1 a 4 (ou o número de opções disponíveis).
        this.keyHandler = (e: KeyboardEvent) => {
            if (e.repeat) return;
            const n = Number(e.key);
            if (Number.isInteger(n) && n >= 1 && n <= choices.length) pick(n - 1);
        };
        document.addEventListener("keydown", this.keyHandler);
    }

    public showGameOver(summary: RunSummary, onRestart: () => void): void {
        this.openOverlay(`
            <div class="sa-modal">
                <div class="sa-kicker">Fim de jogo</div>
                <h1 class="sa-title danger">Game Over</h1>
                <div class="sa-stripe"></div>
                <div class="sa-stats">
                    <div class="sa-stat"><b>${escapeHtml(summary.time)}</b><span>Tempo</span></div>
                    <div class="sa-stat"><b>${summary.level}</b><span>Nível</span></div>
                    <div class="sa-stat"><b>${Math.floor(summary.xp)}</b><span>XP no nível</span></div>
                </div>
                <button class="sa-btn" data-action="restart">Jogar novamente</button>
            </div>
        `);
        this.bindClick("[data-action='restart']", onRestart);
    }

    /** Fecha a tela atual (início, pausa ou upgrade), mantendo o HUD. */
    public closeOverlay(): void {
        if (this.keyHandler) {
            document.removeEventListener("keydown", this.keyHandler);
            this.keyHandler = null;
        }
        this.overlay?.remove();
        this.overlay = null;
    }

    public dispose(): void {
        this.closeOverlay();
        this.root.remove();
    }

    // ------------------------------------------------------------------
    // Auxiliares
    // ------------------------------------------------------------------

    private openOverlay(html: string): void {
        this.closeOverlay();
        const overlay = document.createElement("div");
        overlay.className = "sa-overlay";
        overlay.innerHTML = html;
        this.root.appendChild(overlay);
        this.overlay = overlay;
    }

    private bindClick(selector: string, handler: () => void): void {
        this.overlay?.querySelector(selector)?.addEventListener("click", handler);
    }

    private controlsHelp(): string {
        return `
            <div class="sa-help">
                <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> mover &nbsp;·&nbsp;
                <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> trocar câmera &nbsp;·&nbsp;
                <kbd>Esc</kbd> pausar<br>
                Mouse gira a câmera
            </div>
        `;
    }
}
