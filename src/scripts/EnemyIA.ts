import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { IScript } from "babylonjs-editor-tools";
import { ENEMIES, EnemyStats } from "../entities/enemy";
import { GameState, frameScale } from "../gameState";
import {AdvancedDynamicTexture, Rectangle} from "@babylonjs/gui";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { EnemyModel } from "../entities/enemyModel";
import { BOSS, getBossEncounters } from "../entities/boss";
import type { BossHealth } from "../entities/boss";

const playerCache = new WeakMap<Scene, AbstractMesh>();

function getPlayer(scene: Scene): AbstractMesh | null {
    let player = playerCache.get(scene);

    if (!player || player.isDisposed()) {
        const foundPlayer = scene.getMeshByName("Player");

        if (!foundPlayer) {
            return null;
        }

        player = foundPlayer;
        playerCache.set(scene, player);
    }

    return player;
}
const playerExtentCache = new WeakMap<Scene, number>();

function getPlayerExtent(scene: Scene, player: AbstractMesh): number {
    let extent = playerExtentCache.get(scene);

    if (extent === undefined) {
        player.computeWorldMatrix(true);

        extent = player.getBoundingInfo().boundingBox.extendSizeWorld.x;

        playerExtentCache.set(scene, extent);
    }

    return extent;
}

const enemyHealthUIs = new WeakMap<Scene, AdvancedDynamicTexture>();

function getEnemyHealthUI(scene: Scene): AdvancedDynamicTexture {
    let ui = enemyHealthUIs.get(scene);

    if (!ui) {
        ui = AdvancedDynamicTexture.CreateFullscreenUI(
            "EnemyHealthUI",
            true,
            scene,
        );

        enemyHealthUIs.set(scene, ui);

        scene.onDisposeObservable.addOnce(() => {
            ui?.dispose();
            enemyHealthUIs.delete(scene);
        });
    }

    return ui;
}
export default class EnemyIA implements IScript {

    private stats: EnemyStats = { ...ENEMIES.slime };
    private lastContactDamageTime = 0;
    private contactDamageCooldown = 1000;
    private dead = false;
    private enemyExtentX = 0;
    private movementDirection = Vector3.Zero();
    private facingDirection = Vector3.Zero();
    private previousPosition = Vector3.Zero();
    private hpBg?: Rectangle;
    private hpBar?: Rectangle;
    private boss?: BossHealth;

    public constructor(public mesh: Mesh) {}

    public onStart(): void {
        this.mesh.metadata = this.mesh.metadata ?? {};
        this.mesh.metadata.enemyIAComponent = this;

        const customStats = this.mesh.metadata?.initialStats as EnemyStats | undefined;
        if (customStats) {
            this.stats = { ...customStats };
        }
        this.mesh.computeWorldMatrix(true);

        this.enemyExtentX =
            this.mesh.getBoundingInfo().boundingBox.extendSizeWorld.x;
        this.boss = this.mesh.metadata.boss;
        // Boss usa somente a barra fixa do HUD.
        if (this.boss) return;
        const ui = getEnemyHealthUI(this.mesh.getScene());

        this.hpBg = new Rectangle();
        this.hpBg.width = "115px";
        this.hpBg.height = "10px";
        this.hpBg.thickness = 0;
        this.hpBg.color = "black";
        this.hpBg.background = "black";


        ui.addControl(this.hpBg);

        this.hpBar = new Rectangle();

        this.hpBg.addControl(this.hpBar);

        this.hpBar.width = "100%";
        this.hpBar.height = "100%";
        this.hpBar.thickness = 0;
        this.hpBar.background = "red";
        this.hpBar.horizontalAlignment = Rectangle.HORIZONTAL_ALIGNMENT_LEFT;

        // A barra fica no topo de cada inimigo (eles têm alturas diferentes), não numa altura fixa.
        const topAnchor = new TransformNode("enemy-hp-anchor", this.mesh.getScene());
        topAnchor.parent = this.mesh;
        topAnchor.position.y = this.mesh.getBoundingInfo().boundingBox.extendSize.y;
        this.hpBg.linkWithMesh(topAnchor);
        this.hpBg.linkOffsetY = -12;
        // A barra só aparece depois que o inimigo leva dano.
        this.hpBg.isVisible = false;
    }

    public takedmg(amount: number, fromProjectile: boolean = false): void {

        if (this.dead || this.mesh.isDisposed() || GameState.isPaused || GameState.isGameOver) {
            return;
        }

        if (!fromProjectile) {
            const now = Date.now();
            if (now - this.lastContactDamageTime < this.contactDamageCooldown) return;
            this.lastContactDamageTime = now;
        }

        const finalDamage = amount;


        this.stats.hp -= finalDamage;

        const percent = Math.max(0, Math.min(1, this.stats.hp / this.stats.maxHp));

        if (this.boss) this.boss.hp = Math.max(0, this.stats.hp);
        if (this.hpBar) this.hpBar.width = `${percent * 100}%`;
        if (this.hpBg) this.hpBg.isVisible = true;

        if (this.stats.hp <= 0) {
            this.dead = true;
            const player = getPlayer(this.mesh.getScene());
            const playerComponent = player?.metadata?.playerComponent;

            this.mesh.dispose();
            if (this.boss && typeof playerComponent?.receiveBossReward === "function") {
                playerComponent.receiveBossReward(this.boss.level);
            } else if (!this.boss && playerComponent && typeof playerComponent.addXp === "function") {
                const multiplier = getBossEncounters(this.mesh.getScene()).active ? BOSS.mobXpMultiplier : 1;
                playerComponent.addXp(Math.floor(this.stats.xpDrop * multiplier));
            }
        }
    }

    public onStop(): void {
        this.hpBg?.dispose();
    }


    public onUpdate(): void {
        if (this.dead || this.mesh.isDisposed()) {
            return;
        }

        if (GameState.isPaused || GameState.isGameOver) return;

        const scene = this.mesh.getScene();
        const player = getPlayer(scene);

        if (!player) return;

        // O dano de contato no jogador é tratado em moving.ts (checkEnemyCollisions).

        const dx = player.position.x - this.mesh.position.x;
        const dz = player.position.z - this.mesh.position.z;

        const distanceSquared = dx * dx + dz * dz;

        const playerExtentX = getPlayerExtent(scene, player);
        const stopDistance = this.enemyExtentX + playerExtentX;

        let moved = 0;

        if (distanceSquared > stopDistance * stopDistance) {
            const distance = Math.sqrt(distanceSquared);
            const step = this.stats.speed * frameScale(scene.getEngine().getDeltaTime());

            this.movementDirection.set(
                (dx / distance) * step,
                0,
                (dz / distance) * step
            );

            this.previousPosition.copyFrom(this.mesh.position);
            this.mesh.moveWithCollisions(this.movementDirection);
            moved = Vector3.Distance(this.previousPosition, this.mesh.position);
        }

        // Anima o modelo: passada pela distância andada, olha para o player e ataca quando encosta.
        const model = this.mesh.metadata?.enemyModel as EnemyModel | null | undefined;
        if (model) {
            const attackDistance = stopDistance * 1.05;
            this.facingDirection.set(dx, 0, dz);
            model.update(
                scene.getEngine().getDeltaTime() / 1000,
                moved,
                this.facingDirection,
                distanceSquared <= attackDistance * attackDistance
            );
        }
    }

}
