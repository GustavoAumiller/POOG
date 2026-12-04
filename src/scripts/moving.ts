import { Vector3, Mesh, AbstractMesh } from "@babylonjs/core";
import { IScript } from "babylonjs-editor-tools";
import { Projectile } from "./projectile";
import { PLAYER, PlayerStats } from "../entities/player";
import { PlayerModel } from "../entities/playerModel";
import { WeaponOrbit } from "../entities/weaponModel";
import { GameState, frameScale } from "../gameState";
import { getBossRewardChoices, getUpgradeChoices, Upgrade } from "../entities/upgrade";
import { getWeapon } from "../entities/guns";
import EnemySpawner from "./EnemySpawner";
import { CameraManager } from "./cameraManager";
import { ARENA } from "../entities/arena";
import { GameUI } from "../ui/gameUI";
import { BOSS, BossReward, getBossEncounters } from "../entities/boss";
import { ENEMY_COLLISION_GROUPS } from "../entities/enemy";

const inputMap: { [key: string]: boolean } = {};

const CAMERA_KEYS: { [code: string]: number } = {
    Digit1: 1, Numpad1: 1,
    Digit2: 2, Numpad2: 2,
    Digit3: 3, Numpad3: 3,
};

/** Quantas opções aparecem a cada nível (a da esquerda é sempre vida ou velocidade). */
const UPGRADE_CHOICES = 4;

/** Regeneração passiva: 1 de vida a cada 10 s, sem passar da vida máxima. */
const REGEN_INTERVAL_MS = 10000;

export default class SceneComponent implements IScript {
    // Cópia: upgrades e dano não podem alterar o objeto base em entities/player.ts.
    public statsP: PlayerStats = {
        ...PLAYER.player1,
        weapons: [...PLAYER.player1.weapons],
        damageMultipliers: { ...PLAYER.player1.damageMultipliers },
    };
    private speed = this.statsP.speed;
    private projectiles: Projectile[] = [];
    private lastDamageTime = 0;
    private damageCooldown = 1000;
    private weaponTimers: { [weaponId: string]: number } = {};
    private hud?: GameUI;
    private gameTime = 0;
    private lastDisplayedSecond = -1;
    private regenTimer = 0;
    private modelYawOffset = 0; //mudar caso a camera esteja apontado para lugar errado
    private pointerWasLocked = false; // verifica se o mouse esta travado
    private playerModel?: PlayerModel;
    private weaponOrbit?: WeaponOrbit;
    private targetUpdateTimer = 0;
    private targetUpdateInterval = 100;
    private currentTarget: AbstractMesh | null = null;
    private onKeyDown?: (e: KeyboardEvent) => void;
    private onKeyUp?: (e: KeyboardEvent) => void;
    private onPointerLockChange?: () => void;
    private upgradeScreen: "level" | "boss" | null = null;
    private readonly pendingBossRewards: BossReward[] = [];
    private readonly rewardedBossLevels = new Set<number>();


    public addXp(amount: number): void {
        if (GameState.isGameOver || !Number.isFinite(amount) || amount <= 0) return;
        this.statsP.xp += amount;
        this.refreshHud();
        // Dano em área pode conceder XP enquanto outra escolha já está aberta.
        if (this.upgradeScreen === null && this.statsP.xp >= this.statsP.xpToNextLevel) this.levelUp();
    }

    public receiveBossReward(level: number): void {
        if (GameState.isGameOver || this.rewardedBossLevels.has(level)) return;
        this.rewardedBossLevels.add(level);
        const xp = this.statsP.xpToNextLevel;
        const healed = Math.min(this.statsP.maxHp - this.statsP.hp,
            Math.ceil(this.statsP.maxHp * BOSS.rewardHealFraction));
        this.statsP.hp += healed;
        this.statsP.xp += xp;
        this.pendingBossRewards.push({ level, xp, healed });
        this.refreshHud();
        this.hud?.setBoss(null, null);
        this.continueProgression();
    }

    private levelUp(): void {
        this.statsP.xp -= this.statsP.xpToNextLevel;
        this.statsP.level += 1;
        getBossEncounters(this.mesh.getScene()).reachLevel(this.statsP.level);
        this.statsP.xpToNextLevel = Math.floor(this.statsP.xpToNextLevel * 1.3);
        this.upgradeScreen = "level";
        GameState.isPaused = true;
        for (const k in inputMap) inputMap[k] = false;
        this.refreshHud();
        this.showUpgradeScreen();
    }

    private showUpgradeScreen(): void {
        this.unlockPointer();
        const choices = getUpgradeChoices(this.statsP, UPGRADE_CHOICES);
        this.hud?.showUpgrades(this.statsP.level, choices, (upgrade) => this.chooseUpgrade(upgrade));
    }

    private chooseUpgrade(upgrade: Upgrade): void {
        if (this.upgradeScreen === null || GameState.isGameOver) return;
        this.upgradeScreen = null;
        this.applyUpgrade(upgrade);
        this.hud?.closeOverlay();

        const canvas = this.mesh.getScene().getEngine().getRenderingCanvas();
        setTimeout(() => canvas?.focus(), 50);

        this.continueProgression();
    }

    /** Resolve recompensa e níveis em sequência, mantendo o jogo pausado até terminar. */
    private continueProgression(): void {
        if (GameState.isGameOver || this.upgradeScreen !== null) return;
        const reward = this.pendingBossRewards.shift();
        if (reward) {
            this.upgradeScreen = "boss";
            GameState.isPaused = true;
            for (const k in inputMap) inputMap[k] = false;
            this.unlockPointer();
            const choices = getBossRewardChoices(this.statsP, BOSS.rewardChoices);
            this.hud?.showBossReward(reward, choices, (upgrade) => this.chooseUpgrade(upgrade));
        } else if (this.statsP.xp >= this.statsP.xpToNextLevel) {
            this.levelUp();
        } else {
            this.resumeGame();
        }
    }

    private applyUpgrade(upgrade: Upgrade): void {
        upgrade.apply(this.statsP);
        this.speed = this.statsP.speed;
        this.refreshHud();
    }

    public takedmg(amount: number): void {
        if (GameState.isPaused || GameState.isGameOver) return;

        const now = Date.now();
        if (now - this.lastDamageTime < this.damageCooldown) return;

        this.lastDamageTime = now;
        this.statsP.hp -= amount;
        this.refreshHud();

        if (this.statsP.hp <= 0) {
            this.triggerGameOver();
        }
    }

    private triggerGameOver(): void {
        GameState.isGameOver = true;
        this.pendingBossRewards.length = 0;
        this.upgradeScreen = null;
        this.hud?.setBoss(null, null);
        this.unlockPointer();
        this.hud?.showGameOver(
            {
                time: this.formatTime(this.gameTime),
                level: this.statsP.level,
                xp: this.statsP.xp,
            },
            () => window.location.reload(),
        );
    }

    public constructor(public mesh: Mesh) {}


    //trava o ponteiro para a camera seguir o movimento do mouse
    private lockPointer(): void {
        const canvas = this.mesh.getScene().getEngine().getRenderingCanvas();
        canvas?.focus();
        Promise.resolve(canvas?.requestPointerLock()).catch(() => {});
    }

    private unlockPointer(): void {
        if (document.pointerLockElement) document.exitPointerLock();
    }

    //metodos comum para pausar e despausar o jogo travando e destravando o mouse
    private pauseGame(): void {
        if (GameState.isPaused || GameState.isGameOver) return;
        GameState.isPaused = true;
        for (const k in inputMap) inputMap[k] = false;
        this.hud?.showPause(() => this.resumeGame());
        this.unlockPointer();
    }

    private resumeGame(): void {
        GameState.isPaused = false;
        this.hud?.closeOverlay();
        this.lockPointer();
    }

    private formatTime(ms: number): string {
        const totalSeconds = Math.floor(ms / 1000);
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
    }

    private refreshHud(): void {
        this.hud?.setHud({
            hp: this.statsP.hp,
            maxHp: this.statsP.maxHp,
            level: this.statsP.level,
            xp: this.statsP.xp,
            xpToNext: this.statsP.xpToNextLevel,
            time: this.formatTime(this.gameTime),
        });
    }


    public onStart(): void {
        GameState.isPaused = true;
        GameState.isGameOver = false;
        this.mesh.metadata = this.mesh.metadata ?? {};
        this.mesh.metadata.playerComponent = this;

        const scene = this.mesh.getScene();
        const canvas = scene.getEngine().getRenderingCanvas();

        if (canvas) {
            canvas.setAttribute("tabindex", "1");
            canvas.focus();
        }

        if (this.mesh.rotationQuaternion) {
            this.mesh.rotation = this.mesh.rotationQuaternion.toEulerAngles();
            this.mesh.rotationQuaternion = null;
        }
        // Colisor do jogador: elipsoide do tamanho da caixa, centrado no centro da caixa.
        this.mesh.computeWorldMatrix(true);
        const bounds = this.mesh.getBoundingInfo().boundingBox;
        const halfHeight = bounds.extendSizeWorld.y;
        const centerOffsetY = bounds.centerWorld.y - this.mesh.position.y;
        this.mesh.ellipsoid = bounds.extendSizeWorld.clone();
        this.mesh.ellipsoidOffset = new Vector3(0, centerOffsetY, 0);

        // Apoia o jogador no chão da arena (a cena do editor o deixava flutuando).
        this.mesh.position.y = ARENA.floorY + halfHeight - centerOffsetY;
        this.mesh.computeWorldMatrix(true);

        // O player não pode colidir com a própria caixa de colisão ("box Collider", filha dele):
        // ela gira junto quando o robô mira no inimigo e travava/puxava o movimento.
        // Ela continua valendo para os outros (inimigos), só o player passa a ignorá-la.
        const OWN_COLLIDER_GROUP = 2;
        for (const child of this.mesh.getChildMeshes(false)) {
            if (child.checkCollisions) child.collisionGroup = OWN_COLLIDER_GROUP;
        }
        // Corpos de inimigos bloqueiam uns aos outros; o contato com o jogador
        // continua sendo tratado por checkEnemyCollisions, como antes.
        this.mesh.collisionMask = ~(OWN_COLLIDER_GROUP | ENEMY_COLLISION_GROUPS.mob | ENEMY_COLLISION_GROUPS.boss);
        this.playerModel = new PlayerModel(this.mesh);
        // Armas flutuando em volta do robô (a arma inicial continua no braço).
        this.weaponOrbit = new WeaponOrbit(this.mesh);
        this.weaponOrbit.sync(this.statsP.weapons);

        this.onKeyDown = (e: KeyboardEvent) => {
            if (e.code === "Escape") {
                this.pauseGame();
                return;
            }

            const cameraSlot = CAMERA_KEYS[e.code];

            if (cameraSlot) {
                if (!GameState.isPaused && !GameState.isGameOver) CameraManager.select(cameraSlot);
                return;
            }

            if (!GameState.isPaused && !GameState.isGameOver) {
                inputMap[e.code] = true;
            }
        };

        this.onPointerLockChange = () => {
            if (document.pointerLockElement === canvas) {
                this.pointerWasLocked = true;       // a trava foi concedida
            } else if (this.pointerWasLocked) {
                this.pointerWasLocked = false;      // o navegador tirou a trava (Esc)
                this.pauseGame();
            }
        };

        this.onKeyUp = (e: KeyboardEvent) => {
            inputMap[e.code] = false;
        };

        document.addEventListener("keydown", this.onKeyDown);
        document.addEventListener("keyup", this.onKeyUp);
        document.addEventListener("pointerlockchange", this.onPointerLockChange);

        this.hud = new GameUI();
        this.refreshHud();
        this.hud.showStart(() => this.resumeGame());
    }

    private updateTarget(dt: number): AbstractMesh | null {
        this.targetUpdateTimer += dt;

        if (
            this.targetUpdateTimer >= this.targetUpdateInterval ||
            !this.currentTarget ||
            this.currentTarget.isDisposed()
        ) {
            this.targetUpdateTimer = 0;
            this.currentTarget = this.findClosestEnemy();
        }

        return this.currentTarget;
    }
    private findClosestEnemy(): AbstractMesh | null {
        const enemies = EnemySpawner.enemies;
        if (enemies.length === 0) return null;

        let closest: AbstractMesh = enemies[0];
        let closestDist = Vector3.DistanceSquared(
            this.mesh.position,
            closest.position
        );

        for (const enemy of enemies) {

            const dist = Vector3.DistanceSquared(
                this.mesh.position,
                enemy.position
            );

            if (dist < closestDist) {
                closest = enemy;
                closestDist = dist;
            }
        }
        return closest;
    }

    private checkEnemyCollisions(): void {
        if (Date.now() - this.lastDamageTime < this.damageCooldown) {
            return;
        }

        for (const enemy of EnemySpawner.enemies) {

            const dx = this.mesh.position.x - enemy.position.x;
            const dz = this.mesh.position.z - enemy.position.z;

            const reach = enemy.getBoundingInfo().boundingSphere.radiusWorld
                + this.mesh.getBoundingInfo().boundingSphere.radiusWorld;
            if (dx * dx + dz * dz > reach * reach) {
                continue;
            }

            if (this.mesh.intersectsMesh(enemy, false)) {
                const dmg = enemy.metadata?.initialStats?.dmg ?? 1;
                this.takedmg(dmg);
                break;
            }
        }
    }

    public onUpdate(): void {
        if (!GameState.isGameOver) {
            const encounters = getBossEncounters(this.mesh.getScene());
            this.hud?.setBoss(encounters.active, encounters.warningLevel);
        }
        if (GameState.isPaused || GameState.isGameOver) return;

        const dt = this.mesh.getScene().getEngine().getDeltaTime();

        this.gameTime += dt;

        this.regenTimer += dt;
        if (this.regenTimer >= REGEN_INTERVAL_MS) {
            this.regenTimer -= REGEN_INTERVAL_MS;
            if (this.statsP.hp < this.statsP.maxHp) {
                this.statsP.hp = Math.min(this.statsP.hp + this.statsP.regenAmount, this.statsP.maxHp);
                this.refreshHud();
            }
        }

        const totalSeconds = Math.floor(this.gameTime / 1000);

        if (totalSeconds !== this.lastDisplayedSecond) {
            this.lastDisplayedSecond = totalSeconds;
            this.refreshHud();
        }

        const target = this.updateTarget(dt);

        for (const weaponId of this.statsP.weapons) {
            if (this.weaponTimers[weaponId] === undefined) {
                this.weaponTimers[weaponId] = 0;
            }

            this.weaponTimers[weaponId] += dt;

            const weapon = getWeapon(weaponId);

            let fireRateMultiplier = weapon.fireRateMultiplier;
            if (weaponId === "fast_gun") {
                fireRateMultiplier += this.statsP.fastGunBonusAtkSpeed;
            }
            if (weaponId === "default") {
                fireRateMultiplier *= this.statsP.defaultFireMultiplier;
            }

            const fireCooldown = (1000 / this.statsP.atkspeed) / fireRateMultiplier;

            if (this.weaponTimers[weaponId] >= fireCooldown) {
                if (target) {
                    const direction = target.position.subtract(this.mesh.position);
                    direction.y = 0;

                    const newProjectiles = Projectile.createSpread(
                        this.mesh.getScene(),
                        this.mesh.position,
                        direction,
                        weaponId
                    );
                    this.projectiles.push(...newProjectiles);
                    this.weaponOrbit?.notifyFire(weaponId);
                }
                this.weaponTimers[weaponId] = 0;
            }
        }

        this.projectiles = Projectile.updateAll(
            this.projectiles,
            EnemySpawner.enemies
        );
        // Uma morte pode abrir a recompensa durante a atualização dos projéteis.
        if (GameState.isPaused || GameState.isGameOver) return;
        this.checkEnemyCollisions();
        if (GameState.isGameOver) return;

        // movimento relativo ao giro da camera
        const camYaw = CameraManager.getYaw();
        const forward = new Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
        const right   = new Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
        const move = Vector3.Zero();

        if (inputMap["ArrowUp"]    || inputMap["KeyW"]) move.addInPlace(forward);
        if (inputMap["ArrowDown"]  || inputMap["KeyS"]) move.subtractInPlace(forward);
        if (inputMap["ArrowRight"] || inputMap["KeyD"]) move.addInPlace(right);
        if (inputMap["ArrowLeft"]  || inputMap["KeyA"]) move.subtractInPlace(right);

        const previousPosition = this.mesh.position.clone();
        if (move.lengthSquared() > 0) {
            move.normalize().scaleInPlace(this.speed * frameScale(dt));
            this.mesh.moveWithCollisions(move);
        }

        this.playerModel?.update(dt / 1000, Vector3.Distance(previousPosition, this.mesh.position));
        // Mostra as armas que o jogador tem (muda com os upgrades) e mira no alvo atual.
        this.weaponOrbit?.sync(this.statsP.weapons);
        this.weaponOrbit?.update(dt / 1000, target);

        if (target) {
            const dx = target.position.x - this.mesh.position.x;
            const dz = target.position.z - this.mesh.position.z;
            this.mesh.rotation.y = Math.atan2(dx, dz) + this.modelYawOffset;
        } else if (move.lengthSquared() > 0) {
            this.mesh.rotation.y = Math.atan2(move.x, move.z) + this.modelYawOffset;
        }

        CameraManager.update(this.mesh.position);
    }

    public onStop(): void {
        if (this.onKeyDown) document.removeEventListener("keydown", this.onKeyDown);
        if (this.onKeyUp) document.removeEventListener("keyup", this.onKeyUp);
        if (this.onPointerLockChange) document.removeEventListener("pointerlockchange", this.onPointerLockChange);
        for (const k in inputMap) inputMap[k] = false;
        this.pendingBossRewards.length = 0;
        this.rewardedBossLevels.clear();
        this.upgradeScreen = null;
        getBossEncounters(this.mesh.getScene()).reset();
        this.hud?.dispose();
        this.hud = undefined;

        this.playerModel?.dispose();
        this.weaponOrbit?.dispose();
        this.weaponOrbit = undefined;
        this.playerModel = undefined;
    }
}
