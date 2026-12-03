import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ENEMIES } from "./enemy";
import { FORWARD, getModelMaterial, ModelParts, ModelMaterialOptions, SIDEWAYS } from "./modelParts";

export type EnemyKind = keyof typeof ENEMIES;

// Cores "cyberpunk" compartilhadas pelos inimigos.
export const CYBER_COLORS = {
    neonPink: "#FF2BD6",
    neonRed: "#FF3B30",
    chrome: "#A9B4BF",
    black: "#14161A",
};

interface EnemyAnimationState {
    deltaSeconds: number;
    elapsed: number;
    /** Fase da passada, avança com a distância andada. */
    stride: number;
    /** 0 parado, 1 andando (suavizado). */
    walkBlend: number;
    attacking: boolean;
    /** Tempo desde o início do ataque atual, em segundos. */
    attackTime: number;
}

type EnemyAnimator = (state: EnemyAnimationState) => void;

/**
 * Modelo visual dos inimigos: o cubo original continua responsável por colisões,
 * movimento e barra de vida. Mesmo esquema do PlayerModel (robô): desenhado em
 * 100 unidades, ajustado à caixa do inimigo e com a frente em +Z.
 */
export class EnemyModel {
    public readonly root: TransformNode;
    private readonly scene: Scene;
    private readonly builder: ModelParts;
    private readonly animate: EnemyAnimator;
    private readonly modelScale: number;
    private readonly originalVisibility: boolean;
    private readonly state: EnemyAnimationState = {
        deltaSeconds: 0, elapsed: 0, stride: 0, walkBlend: 0, attacking: false, attackTime: 0,
    };
    private disposed = false;

    public constructor(private readonly enemy: Mesh, public readonly kind: EnemyKind) {
        this.scene = enemy.getScene();
        this.originalVisibility = enemy.isVisible;
        this.root = new TransformNode(`enemy-${kind}`, this.scene);
        this.root.parent = enemy;

        // O modelo é desenhado em 100 unidades e ajustado à caixa local do inimigo.
        const bounds = enemy.getBoundingInfo().boundingBox;
        this.root.position.copyFrom(bounds.center);
        const size = bounds.maximum.subtract(bounds.minimum);
        this.root.scaling.copyFrom(size.scale(1 / 100));
        this.modelScale = Math.max(size.y / 100, 0.001);

        this.builder = new ModelParts(this.scene, `enemy-${kind}`);
        switch (kind) {
            case "slime": this.animate = this.buildSlime(); break;
            case "orc": this.animate = this.buildOrc(); break;
            case "goblin": this.animate = this.buildGoblin(); break;
            default: throw new Error(`Modelo de inimigo desconhecido: ${String(kind)}`);
        }

        this.builder.mergeAllPivots([this.root]);

        // isVisible oculta apenas o cubo; setEnabled(false) desativaria os scripts e filhos.
        enemy.isVisible = false;
        for (const sceneLight of this.scene.lights) {
            const shadows = sceneLight.getShadowGenerator();
            if (shadows instanceof ShadowGenerator) {
                for (const part of this.builder.parts) shadows.addShadowCaster(part, false);
            }
        }
        enemy.onDisposeObservable.addOnce(() => this.dispose());
    }

    /**
     * distance: deslocamento real neste frame (após colisões).
     * direction: para onde o inimigo deve olhar (normalmente o player).
     * attacking: true enquanto encosta no player.
     */
    public update(deltaSeconds: number, distance: number, direction: Vector3 | null, attacking: boolean): void {
        if (this.disposed) return;
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        const s = this.state;
        s.deltaSeconds = dt;
        s.elapsed += dt;
        s.walkBlend += ((distance > 0.001 ? 1 : 0) - s.walkBlend) * (1 - Math.exp(-12 * dt));
        // A passada é medida em unidades do modelo (100), igual ao robô.
        s.stride = (s.stride + (distance / this.modelScale) * Math.PI / 45) % (Math.PI * 2);
        if (attacking && !s.attacking) s.attackTime = 0;
        s.attacking = attacking;
        s.attackTime += dt;

        if (direction && direction.lengthSquared() > 1e-6) {
            const target = Math.atan2(direction.x, direction.z);
            let diff = target - this.root.rotation.y;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            this.root.rotation.y += diff * (1 - Math.exp(-10 * dt));
        }

        this.animate(s);
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const sceneLight of this.scene.lights) {
            const shadows = sceneLight.getShadowGenerator();
            if (shadows instanceof ShadowGenerator) {
                for (const part of this.builder.parts) shadows.removeShadowCaster(part, false);
            }
        }
        // Os materiais são compartilhados entre inimigos; só a geometria é descartada.
        this.root.dispose(false, false);
        if (!this.enemy.isDisposed()) this.enemy.isVisible = this.originalVisibility;
    }

    private mat(name: string, hex: string, options?: ModelMaterialOptions) {
        return getModelMaterial(this.scene, `${this.kind}-${name}`, hex, options);
    }

    /** Mesmos papéis de material do robô: principal, escuro, articulações, cromado e luz. */
    private enemyMats(main: string, dark: string, light: string) {
        return {
            main: this.mat("main", main, { roughness: 0.7 }),
            dark: this.mat("dark", dark, { roughness: 0.8 }),
            joints: this.mat("joints", CYBER_COLORS.black, { metallic: 0.6, roughness: 0.4 }),
            trim: this.mat("trim", CYBER_COLORS.chrome, { metallic: 0.85, roughness: 0.25 }),
            light: this.mat("light", light, { emissive: true }),
        };
    }

    // -----------------------------------------------------------------
    //  SLIME: cubo de gelatina com olhar vazio e boca triste
    // -----------------------------------------------------------------
    private buildSlime(): EnemyAnimator {
        const k = this.builder;
        const gel = this.mat("gel", "#4FE07A", { alpha: 0.55, roughness: 0.15, metallic: 0 });
        const core = this.mat("core", "#1F8A3C", { roughness: 0.4, glow: 0.25 });
        const dark = this.mat("dark", "#0E3B1C", { roughness: 0.6 });
        const voidMat = this.mat("void", "#020403", { roughness: 1, metallic: 0 });

        const body = k.pivot("body", this.root, 0, -50, 0); // pivô no chão, para "amassar"
        k.box("gel-block", body, [96, 78, 96], [0, 39, 0], gel);
        k.box("gel-top", body, [76, 12, 76], [0, 84, 0], gel);
        const corePivot = k.pivot("core-pivot", body, 0, 38, -6);
        k.box("core", corePivot, [30, 30, 30], [0, 0, 0], core, [0.6, 0.6, 0]);

        // olhos vazios: buracos escuros, sem pupila nem brilho
        for (const side of [-1, 1]) {
            k.box(`eye-rim-${side}`, body, [20, 30, 2], [side * 20, 54, 48.6], dark);
            k.box(`eye-void-${side}`, body, [13, 23, 2], [side * 20, 54, 49.4], voidMat);
        }
        // boca triste (formato ∩)
        k.box("mouth-top", body, [26, 4, 2], [0, 30, 49], dark);
        k.box("mouth-left", body, [4, 11, 2], [-11, 25.5, 49], dark);
        k.box("mouth-right", body, [4, 11, 2], [11, 25.5, 49], dark);

        return (s) => {
            // quica sempre devagar; andando, o pulo fica mais alto
            const b = Math.sin(s.elapsed * 4);
            const hop = 4 + s.walkBlend * 6;
            body.scaling.set(1 - b * 0.05, 1 + b * 0.08, 1 - b * 0.05);
            body.position.y = -50 + Math.max(0, Math.sin(s.elapsed * 4 - 0.6)) * hop;
        };
    }

    // -----------------------------------------------------------------
    //  ORC: grandalhão com visor, moicano, colete aberto e taco com espinhos
    // -----------------------------------------------------------------
    private buildOrc(): EnemyAnimator {
        const k = this.builder;
        const m = this.enemyMats("#6E8B4E", "#33302E", CYBER_COLORS.neonRed);
        const bone = this.mat("bone", "#E8DCC0", { roughness: 0.6 });
        const hair = this.mat("hair", "#E0309F", { roughness: 0.6, glow: 0.2 });

        const leg = (name: string, x: number) => {
            const p = k.pivot(`${name}-leg`, this.root, x, -8, 0);
            k.box(`${name}-thigh`, p, [18, 20, 18], [0, -10, 0], m.dark);
            k.cylinder(`${name}-knee`, p, 19, 12, [0, -21, 0], m.joints, SIDEWAYS);
            k.box(`${name}-shin`, p, [17, 14, 18], [0, -28, 0], m.dark);
            k.box(`${name}-boot`, p, [21, 10, 26], [0, -37, 3], m.joints);
            return p;
        };
        const leftLeg = leg("left", -13);
        const rightLeg = leg("right", 13);

        const torso = k.pivot("torso", this.root);
        k.box("chest", torso, [44, 30, 26], [0, 12, 0], m.main);
        k.box("vest-left", torso, [15, 31, 28], [-15, 12, 0], m.dark);
        k.box("vest-right", torso, [15, 31, 28], [15, 12, 0], m.dark);
        k.box("belt", torso, [46, 8, 28], [0, -4, 0], m.joints);
        k.box("buckle", torso, [12, 7, 2], [0, -4, 14.5], m.trim);
        k.box("buckle-light", torso, [6, 2, 1], [0, -4, 15.9], m.light);
        k.box("back-implant", torso, [20, 16, 6], [0, 14, -16], m.dark);
        k.box("implant-light", torso, [12, 3, 1], [0, 14, -19.5], m.light);

        const head = k.pivot("head", torso, 0, 28, 2);
        k.cylinder("neck", head, 6, 14, [0, 2, 0], m.joints);
        k.box("head", head, [28, 24, 24], [0, 16, 0], m.main);
        k.box("jaw", head, [30, 9, 26], [0, 6, 1], m.main);
        k.box("visor-frame", head, [30, 8, 4], [0, 19, 12], m.joints);
        k.box("visor", head, [24, 4, 1], [0, 19, 14.4], m.light);
        for (const side of [-1, 1]) {
            k.cylinder(`tusk-${side}`, head, 8, 4, [side * 8, 11, 14], bone, undefined, { top: 0, tessellation: 4 });
            const ear = k.pivot(`ear-${side}`, head, side * 14, 19, 0);
            ear.rotation.z = side * -0.7;
            k.cylinder(`ear-mesh-${side}`, ear, 11, 7, [0, 5.5, 0], m.main, undefined, { top: 0, tessellation: 4 });
        }

        // moicano: espinhos laterais posicionados no Babylon Editor
        const leftSpike = k.pivot("mohawk-left", head, -6, 28, 0);
        leftSpike.rotation.z = 0.3;
        const spikeL = k.cylinder("spike-left", leftSpike, 9, 8, [6, 2.62, 7.49], hair, undefined, { top: 0, tessellation: 4 });
        ModelParts.setQuaternion(spikeL, [-0.10086641, -0.61665231, -0.08008915, 0.77662837]);

        const midSpike = k.pivot("mohawk-middle", head, 0, 28, 0);
        k.cylinder("spike-middle", midSpike, 12, 8, [0, 5, 0], hair, undefined, { top: 0, tessellation: 4 });

        const rightSpike = k.pivot("mohawk-right", head, 6, 28, 0);
        rightSpike.rotation.z = -0.3;
        const spikeR = k.cylinder("spike-right", rightSpike, 9, 8, [-6.38, 2.77, -7.86], hair, undefined, { top: 0, tessellation: 4 });
        ModelParts.setQuaternion(spikeR, [0.05247425, -0.01809106, 0.1892277, 0.98036322]);
        spikeR.scaling.x = 1.01;

        const arm = (name: string, x: number, cyber: boolean) => {
            const p = k.pivot(`${name}-arm`, torso, x, 20, 0);
            k.box(`${name}-shoulder`, p, [18, 14, 20], [0, 2, 0], m.dark);
            k.box(`${name}-upper-arm`, p, [13, 20, 13], [0, -12, 0], m.main);
            k.cylinder(`${name}-elbow`, p, 14, 10, [0, -23, 0], m.joints, SIDEWAYS);
            k.box(`${name}-forearm`, p, [15, 14, 16], [0, -31, 0], cyber ? m.trim : m.main);
            k.box(`${name}-fist`, p, [15, 11, 15], [0, -42, 1], m.main);
            return p;
        };
        const clubArm = arm("right", 30, true);
        const freeArm = arm("left", -30, false);

        // taco com espinhos
        const club = k.pivot("club", clubArm, 0, -42, 4);
        club.rotation.x = 1.15;
        k.cylinder("handle", club, 20, 6, [0, 8, 0], m.joints);
        k.box("bat", club, [10, 40, 9], [0, 36, 0], m.dark);
        k.box("bat-cap", club, [12, 6, 10], [0, 58, 0], m.trim);
        k.box("bat-light", club, [2, 32, 1], [0, 36, 5], m.light);
        for (const y of [30, 44]) {
            for (const side of [-1, 1]) {
                k.cylinder(`bat-spike-${y}-${side}`, club, 8, 4, [side * 7, y, 0], m.trim,
                    [0, 0, -side * Math.PI / 2], { top: 0, tessellation: 4 });
            }
        }

        return (s) => {
            const swing = Math.sin(s.stride) * s.walkBlend;
            leftLeg.rotation.x = swing * 0.35;
            rightLeg.rotation.x = -swing * 0.35;
            freeArm.rotation.x = -swing * 0.3;
            torso.position.y = Math.abs(swing) * 1.5 + Math.sin(s.elapsed * 2) * 0.4 * (1 - s.walkBlend);
            if (s.attacking) {
                // levanta o taco e bate, a cada 1,2 s
                const cycle = (s.attackTime % 1.2) / 1.2;
                clubArm.rotation.x = cycle < 0.7 ? -cycle / 0.7 * 1.6 : -1.6 + (cycle - 0.7) / 0.3 * 1.9;
            } else {
                clubArm.rotation.x += (swing * 0.15 - clubArm.rotation.x) * (1 - Math.exp(-10 * s.deltaSeconds));
            }
        };
    }

    // -----------------------------------------------------------------
    //  GOBLIN: monóculo, boné com módulo, faca e braço-broca
    // -----------------------------------------------------------------
    private buildGoblin(): EnemyAnimator {
        const k = this.builder;
        const m = this.enemyMats("#9BC43A", "#3B2A4F", CYBER_COLORS.neonPink);
        const vest = this.mat("vest", "#6B3FA0", { roughness: 0.8 });
        const lens = this.mat("lens", CYBER_COLORS.neonRed, { emissive: true });
        const eye = this.mat("eye", "#FFD23F", { emissive: true });
        const tooth = this.mat("tooth", "#F2EEDC", { roughness: 0.5 });

        // pés pontudos: comprimento ajustado no Babylon Editor
        const leg = (name: string, x: number, toeWidth: number) => {
            const p = k.pivot(`${name}-leg`, this.root, x, -20, 0);
            k.box(`${name}-thigh`, p, [10, 12, 10], [0, -6, 0], m.dark);
            k.cylinder(`${name}-knee`, p, 11, 7, [0, -13, 0], m.joints, SIDEWAYS);
            k.box(`${name}-shin`, p, [9, 10, 9], [0, -19, 0], m.main);
            k.box(`${name}-foot`, p, [11, 6, 16], [0, -27, 3], m.joints);
            const toe = k.cylinder(`${name}-toe`, p, 8, 6, [0, -27, 14], m.trim, FORWARD, { top: 0, tessellation: 4 });
            toe.scaling.x = toeWidth;
            return p;
        };
        const leftLeg = leg("left", -8, 2.04);
        const rightLeg = leg("right", 8, 1.91);

        const torso = k.pivot("torso", this.root, 0, -4, 0);
        torso.rotation.x = 0.1;
        k.box("torso", torso, [30, 26, 20], [0, 0, 0], vest);
        k.box("chest-inset", torso, [20, 14, 2], [0, 2, 10.5], m.dark);
        k.box("chest-light", torso, [10, 3, 1], [0, 4, 11.6], m.light);
        k.box("belt", torso, [32, 6, 22], [0, -12, 0], m.joints);
        k.box("battery", torso, [16, 18, 8], [0, 0, -13], m.dark);
        k.box("battery-light", torso, [10, 3, 1], [0, 4, -17.4], m.light);

        const head = k.pivot("head", torso, 0, 16, 3);
        k.box("head", head, [30, 24, 24], [0, 8, 0], m.main);
        k.box("nose", head, [6, 7, 6], [0, 5, 14], m.main).scaling.y = 1.11;
        k.box("cap", head, [32, 9, 26], [0, 24, 0], m.dark);
        k.box("cap-module", head, [14, 7, 10], [3, 31, 1], m.joints);
        k.box("module-light", head, [10, 3, 1], [3, 31, 6.4], m.light);
        // monóculo cibernético e olho normal
        k.cylinder("monocle", head, 4, 14, [8, 9, 12.5], m.trim, FORWARD, { tessellation: 12 });
        k.cylinder("monocle-lens", head, 1, 10, [8, 9, 14.6], lens, FORWARD, { tessellation: 12 }).scaling.x = 1.05;
        k.box("eye", head, [7, 6, 2], [-8, 9, 12.5], eye);
        k.box("pupil", head, [3, 4, 1], [-7.8, 9.2, 13.8], m.joints).scaling.x = 0.48;
        k.box("mouth", head, [16, 3, 2], [0, -1, 12.5], m.joints);
        k.box("fang-left", head, [2.5, 4, 1], [-5, -3.5, 13.2], tooth).scaling.set(0.72, 0.98, 1);
        k.box("fang-right", head, [2.5, 4, 1], [5, -3.5, 13.2], tooth).scaling.x = 0.74;
        for (const [side, width] of [[-1, 0.82], [1, 0.81]]) {
            const ear = k.pivot(`ear-${side}`, head, side * 16, 10, 2);
            ear.rotation.z = side * -1.2;
            k.cylinder(`ear-mesh-${side}`, ear, 26, 11, [0, 13, 0], m.main, undefined, { top: 0, tessellation: 4 })
                .scaling.x = width;
        }

        const arm = (name: string, x: number, cyber: boolean) => {
            const p = k.pivot(`${name}-arm`, torso, x, 9, 0);
            k.box(`${name}-shoulder`, p, [11, 9, 12], [0, 1, 0], cyber ? m.trim : vest);
            k.box(`${name}-upper-arm`, p, [7, 12, 7], [0, -8, 0], m.main);
            k.cylinder(`${name}-elbow`, p, 8, 6, [0, -15, 0], m.joints, SIDEWAYS);
            k.box(`${name}-forearm`, p, cyber ? [10, 13, 10] : [8, 11, 8], [0, -21, 0], cyber ? m.trim : m.main);
            if (cyber) k.box(`${name}-forearm-light`, p, [10.5, 2, 10.5], [0, -25, 0], m.light);
            else k.box(`${name}-hand`, p, [9, 7, 9], [0, -30, 1], m.main);
            return p;
        };
        const knifeArm = arm("right", 19, false);
        const drillArm = arm("left", -19, true);

        const knife = k.pivot("knife", knifeArm, 0, -30, 3);
        knife.rotation.x = Math.PI / 2;
        k.cylinder("grip", knife, 7, 4, [0, 0, 0], m.joints);
        k.box("blade", knife, [4, 18, 1.5], [0, 13, 0], m.trim);
        k.box("blade-light", knife, [0.8, 16, 1.7], [2.2, 12, 0], m.light);
        k.cylinder("tip", knife, 6, 4, [0, 25, 0], m.trim, undefined, { top: 0, tessellation: 4 });

        const drill = k.pivot("drill", drillArm, 0, -28, 0);
        k.cylinder("drill-base", drill, 4, 11, [0, -1, 0], m.joints);
        k.cylinder("drill-cone", drill, 20, 10, [0, -13, 0], m.trim, undefined, { top: 10, bottom: 0, tessellation: 6 });

        return (s) => {
            const swing = Math.sin(s.stride) * s.walkBlend;
            leftLeg.rotation.x = swing * 0.5;
            rightLeg.rotation.x = -swing * 0.5;
            torso.position.y = -4 + Math.abs(swing) * 2;
            // braço-broca apontado para frente
            drillArm.rotation.x = -1.2 + Math.sin(s.elapsed * 2) * 0.15;
            if (s.attacking) {
                // estocada com a faca a cada 0,9 s
                const cycle = (s.attackTime % 0.9) / 0.9;
                knifeArm.rotation.x = cycle < 0.6 ? -0.2 - cycle * 0.5 : -0.5 - Math.sin((cycle - 0.6) / 0.4 * Math.PI) * 0.9;
            } else {
                knifeArm.rotation.x = -0.2 - swing * 0.2;
            }
        };
    }
}
