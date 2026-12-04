import "@babylonjs/core/Rendering/outlineRenderer"; // contorno cartunesco da metralhadora e da shotgun
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Space } from "@babylonjs/core/Maths/math.axis";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getWeapon } from "./guns";
import { FORWARD, getModelMaterial, ModelMaterialOptions, ModelParts, SIDEWAYS } from "./modelParts";
import { ROBOT_COLORS } from "./playerModel";

/** Ajustes da órbita (em unidades do modelo do robô: o robô tem 100 de altura). */
export const WEAPON_ORBIT = {
    radius: 80,      // distância do centro do robô
    height: 12,      // altura (o peito do robô)
    speed: 0.8,      // giro da órbita, em radianos por segundo
    bob: 4,          // sobe e desce de cada arma
    weaponScale: 0.9,
};

/** Armas que flutuam. A arma inicial ("default") continua sendo o blaster no braço do robô. */
const FLOATING_WEAPONS = ["plasma_cannon", "fast_gun", "shotgun"];

interface WeaponAnimationState {
    deltaSeconds: number;
    elapsed: number;
    /** 1 logo após o disparo, cai até 0. */
    kick: number;
    /** true apenas no frame do disparo. */
    fired: boolean;
}

interface WeaponVisual {
    id: string;
    slot: TransformNode;   // posição na órbita
    aim: TransformNode;    // aponta para o alvo
    body: TransformNode;   // coice para trás ao atirar
    parts: Mesh[];
    phase: number;
    kick: number;
    fired: boolean;
    elapsed: number;
    animate: (state: WeaponAnimationState) => void;
}

interface WeaponBuild {
    /** Comprimento da arma (para girar pelo meio). */
    length: number;
    animate: (state: WeaponAnimationState) => void;
}

export type WeaponBuilder = (k: ModelParts, body: TransformNode, mats: WeaponMaterials) => WeaponBuild;

/**
 * Armas flutuando em volta do robô. Mesmo esquema do PlayerModel: o modelo é preso ao
 * Player, desenhado em 100 unidades e ajustado à caixa dele. Mostra só as armas que o
 * jogador já tem (statsP.weapons) e todas miram no inimigo mais próximo.
 */
export class WeaponOrbit {
    public readonly root: TransformNode;
    private readonly scene: Scene;
    private readonly ring: TransformNode;
    private readonly weapons = new Map<string, WeaponVisual>();
    private weaponsKey = "";
    private orbitAngle = 0;
    private elapsed = 0;
    private disposed = false;
    private readonly tmpTarget = new Vector3();
    private readonly tmpForward = new Vector3();

    public constructor(private readonly player: Mesh) {
        this.scene = player.getScene();
        this.root = new TransformNode("weapon-orbit", this.scene);
        this.root.parent = player;

        const bounds = player.getBoundingInfo().boundingBox;
        this.root.position.copyFrom(bounds.center);
        const size = bounds.maximum.subtract(bounds.minimum);
        this.root.scaling.copyFrom(size.scale(1 / 100));

        this.ring = new TransformNode("weapon-orbit-ring", this.scene);
        this.ring.parent = this.root;
        this.ring.position.y = WEAPON_ORBIT.height;
    }

    /** Cria/remove os modelos conforme a lista de armas do jogador. Barato: só age quando a lista muda. */
    public sync(weaponIds: string[]): void {
        if (this.disposed) return;
        const ids = weaponIds.filter(id => FLOATING_WEAPONS.includes(id));
        const key = ids.join(",");
        if (key === this.weaponsKey) return;
        this.weaponsKey = key;

        for (const [id, weapon] of this.weapons) {
            if (!ids.includes(id)) this.removeWeapon(id, weapon);
        }
        ids.forEach((id, index) => {
            const weapon = this.weapons.get(id) ?? this.createWeapon(id);
            if (weapon) weapon.phase = (index / ids.length) * Math.PI * 2;
        });
    }

    /** Chamado pelo moving.ts no momento em que a arma dispara: dá o coice. */
    public notifyFire(weaponId: string): void {
        const weapon = this.weapons.get(weaponId);
        if (!weapon) return;
        weapon.kick = 1;
        weapon.fired = true;
    }

    public update(deltaSeconds: number, target: AbstractMesh | null): void {
        if (this.disposed || this.weapons.size === 0) return;
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        this.elapsed += dt;
        this.orbitAngle += dt * WEAPON_ORBIT.speed;

        // Sem alvo, as armas apontam para a frente do robô.
        this.player.getDirectionToRef(Vector3.Forward(), this.tmpForward);

        for (const weapon of this.weapons.values()) {
            const angle = this.orbitAngle + weapon.phase;
            weapon.slot.position.set(
                Math.cos(angle) * WEAPON_ORBIT.radius,
                Math.sin(this.elapsed * 2 + weapon.phase) * WEAPON_ORBIT.bob,
                Math.sin(angle) * WEAPON_ORBIT.radius,
            );

            weapon.aim.computeWorldMatrix(true);
            const origin = weapon.aim.getAbsolutePosition();
            if (target && !target.isDisposed()) {
                // Mira na horizontal, igual aos tiros (que andam sem subir nem descer).
                this.tmpTarget.set(target.position.x, origin.y, target.position.z);
            } else {
                this.tmpTarget.copyFrom(origin).addInPlace(this.tmpForward.scale(100));
            }
            weapon.aim.lookAt(this.tmpTarget, 0, 0, 0, Space.WORLD);

            weapon.kick = Math.max(0, weapon.kick - dt * 6);
            weapon.elapsed += dt;
            weapon.animate({ deltaSeconds: dt, elapsed: weapon.elapsed, kick: weapon.kick, fired: weapon.fired });
            weapon.fired = false;
        }
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const [id, weapon] of this.weapons) this.removeWeapon(id, weapon);
        this.root.dispose(false, false);
    }

    private createWeapon(id: string): WeaponVisual | null {
        const build = WEAPON_BUILDERS[id];
        if (!build) return null;

        const k = new ModelParts(this.scene, `weapon-${id}`);
        const slot = new TransformNode(`weapon-${id}-slot`, this.scene);
        slot.parent = this.ring;
        const aim = new TransformNode(`weapon-${id}-aim`, this.scene);
        aim.parent = slot;
        aim.scaling.setAll(WEAPON_ORBIT.weaponScale);
        const body = k.pivot("body", aim);

        const mats = weaponMaterials(this.scene, id);
        const built = build(k, body, mats);
        // Gira pelo meio da arma, e não pela traseira.
        body.position.z = -built.length / 2;
        const restZ = body.position.z;

        k.mergeAllPivots();

        const weapon: WeaponVisual = {
            id, slot, aim, body, parts: k.parts, phase: 0, kick: 0, fired: false, elapsed: 0,
            animate: (state) => {
                body.position.z = restZ - state.kick * 6; // coice
                built.animate(state);
            },
        };
        this.weapons.set(id, weapon);

        for (const sceneLight of this.scene.lights) {
            const shadows = sceneLight.getShadowGenerator();
            if (shadows instanceof ShadowGenerator) {
                for (const part of weapon.parts) shadows.addShadowCaster(part, false);
            }
        }
        return weapon;
    }

    private removeWeapon(id: string, weapon: WeaponVisual): void {
        for (const sceneLight of this.scene.lights) {
            const shadows = sceneLight.getShadowGenerator();
            if (shadows instanceof ShadowGenerator) {
                for (const part of weapon.parts) shadows.removeShadowCaster(part, false);
            }
        }
        weapon.slot.dispose(false, false);
        this.weapons.delete(id);
    }
}

// ---------------------------------------------------------------------
//  Materiais: paleta do robô + a cor do tiro de cada arma como luz
// ---------------------------------------------------------------------
export type WeaponMaterials = ReturnType<typeof weaponMaterials>;

export function weaponMaterials(scene: Scene, id: string) {
    const mat = (name: string, hex: string, options?: ModelMaterialOptions) =>
        getModelMaterial(scene, `weapon-${id}-${name}`, hex, options);
    const accent = getWeapon(id).color.toHexString();
    return {
        mat,
        armor: mat("armor", ROBOT_COLORS.armor, { metallic: 0.35, roughness: 0.5 }),
        dark: mat("dark", ROBOT_COLORS.dark, { metallic: 0.5, roughness: 0.5 }),
        joints: mat("joints", ROBOT_COLORS.joints, { metallic: 0.7, roughness: 0.35 }),
        trim: mat("trim", ROBOT_COLORS.trim, { metallic: 0.6, roughness: 0.3 }),
        light: mat("light", ROBOT_COLORS.light, { emissive: true }),
        accent: mat("accent", accent === "#000000" ? "#FFD400" : accent, { emissive: true }),
    };
}

function addOutline(parts: Mesh[], width: number, skip: (part: Mesh) => boolean = () => false): void {
    for (const part of parts) {
        if (skip(part)) continue;
        part.renderOutline = true;
        part.outlineColor = Color3.Black();
        part.outlineWidth = width;
    }
}

// ---------------------------------------------------------------------
//  Rifle de plasma (sniper): cano longo, bobinas roxas e luneta
// ---------------------------------------------------------------------
const plasmaRifle: WeaponBuilder = (k, body, m) => {
    k.box("battery", body, [9, 10, 10], [0, 0, -4], m.armor);
    k.box("battery-glow", body, [9.5, 2, 7], [0, 2, -4], m.accent);
    k.box("receiver", body, [12, 13, 30], [0, 0, 15], m.dark);
    k.box("top-armor", body, [13, 5, 24], [0, 8.5, 14], m.armor);
    for (const side of [-1, 1]) k.box(`side-light-${side}`, body, [1, 2, 18], [side * 6.5, -2, 15], m.light);
    k.cylinder("barrel", body, 46, 6, [0, 1, 53], m.trim, FORWARD);
    // cada bobina tem seu pivô para pulsar
    const coils = [36, 44, 52, 60].map((z, i) => {
        const coil = k.pivot(`coil-${i}`, body, 0, 1, z);
        k.cylinder(`coil-mesh-${i}`, coil, 2.5, 10, [0, 0, 0], m.accent, FORWARD);
        return coil;
    });
    k.box("muzzle-brake", body, [10, 7, 8], [0, 1, 78], m.dark);
    for (const side of [-1, 1]) k.box(`brake-vent-${side}`, body, [1, 4, 5], [side * 5.2, 1, 78], m.accent);
    k.cylinder("tip-glow", body, 1, 4, [0, 1, 82.2], m.accent, FORWARD);
    // luneta
    k.box("mount-a", body, [3, 5, 3], [0, 13, 8], m.joints);
    k.box("mount-b", body, [3, 5, 3], [0, 13, 22], m.joints);
    k.cylinder("scope", body, 24, 6, [0, 17, 15], m.dark, FORWARD);
    k.cylinder("scope-front", body, 3, 8, [0, 17, 28], m.armor, FORWARD);
    k.cylinder("lens", body, 0.6, 6, [0, 17, 29.8], m.accent, FORWARD);
    k.cylinder("scope-back", body, 3, 7, [0, 17, 2.5], m.armor, FORWARD);

    return {
        length: 86,
        animate: (s) => {
            // bobinas pulsam devagar e brilham forte logo após o tiro
            coils.forEach((coil, i) => {
                const pulse = Math.max(0, Math.sin(s.elapsed * 4 - i * 0.8)) * 0.2 + s.kick * 0.35;
                coil.scaling.set(1 + pulse, 1, 1 + pulse);
            });
        },
    };
};

// ---------------------------------------------------------------------
//  Metralhadora rotativa (cartunesca): 6 canos girando e tambor lateral
// ---------------------------------------------------------------------
const rotaryGun: WeaponBuilder = (k, body, m) => {
    const black = m.mat("black", "#111111", { roughness: 0.35, metallic: 0.3 });
    const hazard = m.mat("hazard", "#111111", { roughness: 0.5 });
    k.box("gun-body", body, [16, 15, 22], [0, 0, 11], m.armor);
    for (const z of [3, 9, 15]) k.box(`hazard-${z}`, body, [16.6, 12, 3], [0, -0.5, z], hazard, [0.5, 0, 0]);
    k.box("handle-a", body, [3, 7, 3], [0, 10, 5], m.dark);
    k.box("handle-b", body, [3, 7, 3], [0, 10, 18], m.dark);
    k.box("handle-top", body, [4, 3, 16], [0, 14, 11.5], m.dark);
    k.cylinder("front-ring", body, 5, 19, [0, 0, 24.5], m.dark, FORWARD, { tessellation: 12 });
    const rotor = k.pivot("rotor", body, 0, 0, 27);
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.cylinder(`barrel-${i}`, rotor, 26, 4.5, [Math.cos(a) * 5.5, Math.sin(a) * 5.5, 13], black, FORWARD);
        k.cylinder(`barrel-tip-${i}`, rotor, 2, 5.5, [Math.cos(a) * 5.5, Math.sin(a) * 5.5, 26], m.trim, FORWARD);
    }
    k.cylinder("axle", rotor, 28, 4, [0, 0, 14], m.trim, FORWARD);
    k.cylinder("clamp", rotor, 3, 18, [0, 0, 18], m.dark, FORWARD, { tessellation: 12 });
    // tambor de munição lateral
    k.cylinder("drum", body, 9, 20, [-13, -3, 11], m.dark, [0, 0, Math.PI / 2], { tessellation: 14 });
    k.cylinder("drum-cap", body, 1, 12, [-17.8, -3, 11], m.light, [0, 0, Math.PI / 2], { tessellation: 14 });
    k.box("feed", body, [6, 5, 6], [-7, -3, 11], m.joints);

    let spin = 0;
    let outlined = false;
    return {
        length: 54,
        animate: (s) => {
            if (!outlined) {
                // contorno depois do merge (as peças finais só existem aqui)
                addOutline(k.parts, 0.5, part => part.material === hazard);
                outlined = true;
            }
            // gira devagar e acelera ao atirar
            spin = Math.max(spin - s.deltaSeconds * 20, 3);
            if (s.fired) spin = 25;
            rotor.rotation.z += s.deltaSeconds * spin;
        },
    };
};

// ---------------------------------------------------------------------
//  Shotgun de cano duplo (cartunesca): pump anima depois de cada tiro
// ---------------------------------------------------------------------
const doubleShotgun: WeaponBuilder = (k, body, m) => {
    const red = m.mat("shell-red", "#FF0000", { roughness: 0.45, glow: 0.2 });
    const brass = m.mat("brass", "#FFC23A", { metallic: 0.6, roughness: 0.3 });
    k.box("gun-body", body, [15, 13, 22], [0, 0, 11], m.dark);
    k.box("cover", body, [16, 5, 16], [0, 8, 9], m.armor);
    for (const side of [-1, 1]) {
        k.cylinder(`barrel-${side}`, body, 30, 8, [side * 4.2, 2, 37], m.trim, FORWARD, { tessellation: 10 });
        k.cylinder(`muzzle-${side}`, body, 5, 10, [side * 4.2, 2, 52], m.armor, FORWARD, { bottom: 9, top: 11, tessellation: 10 });
        k.cylinder(`bore-${side}`, body, 0.6, 5.5, [side * 4.2, 2, 54.6], m.joints, FORWARD, { tessellation: 10 });
    }
    k.box("rib", body, [2, 2, 30], [0, 6.5, 37], m.dark);
    k.box("bead", body, [2.5, 2.5, 2.5], [0, 8, 51], m.accent);
    // pump num pivô próprio para deslizar
    const pump = k.pivot("pump", body, 0, -4, 31);
    k.box("pump-mesh", pump, [17, 7, 13], [0, 0, 0], m.armor);
    for (const z of [-4, 0, 4]) k.box(`groove-${z}`, pump, [17.4, 7.4, 1.2], [0, 0, z], m.joints);
    // porta-cartuchos lateral
    k.box("holder", body, [2, 9, 18], [8.5, 0, 10], m.joints);
    for (const z of [4, 10, 16]) {
        k.cylinder(`shell-${z}`, body, 9, 4.5, [10.5, 0.5, z], red);
        k.cylinder(`shell-base-${z}`, body, 2.5, 5, [10.5, -4.8, z], brass);
    }
    k.box("energy", body, [1, 3, 14], [-7.6, 1, 11], m.accent);

    let pumpTime = 1;
    let outlined = false;
    return {
        length: 56,
        animate: (s) => {
            if (!outlined) {
                addOutline(k.parts, 0.5);
                outlined = true;
            }
            // depois do tiro, puxa o pump para trás e volta
            if (s.fired) pumpTime = 0;
            pumpTime += s.deltaSeconds;
            const t = Math.min(pumpTime / 0.35, 1);
            pump.position.z = 31 - Math.sin(t * Math.PI) * 6;
        },
    };
};

// ---------------------------------------------------------------------
//  Arma inicial: o próprio braço do robô com o blaster. Não flutua na órbita;
//  o modelo existe para a miniatura do upgrade (o braço é girado para apontar para +Z).
// ---------------------------------------------------------------------
const armBlaster: WeaponBuilder = (k, body, m) => {
    const arm = k.pivot("arm", body, 0, -16, -11.5);
    arm.rotation.x = -Math.PI / 2;
    k.box("shoulder", arm, [16, 15, 23], [0, 3, 0], m.armor);
    k.box("shoulder-stripe", arm, [17, 3, 17], [0, 5, 0], m.trim);
    k.box("upper-arm", arm, [10, 17, 12], [0, -10, 0], m.dark);
    k.cylinder("elbow", arm, 12, 9, [0, -19, 0], m.joints, SIDEWAYS);
    k.box("forearm", arm, [13, 13, 15], [0, -26, 1], m.armor);
    k.box("hand", arm, [10, 7, 11], [0, -35, 2], m.dark);
    k.box("blaster", arm, [12, 12, 27], [0, -28, 18], m.dark);
    k.box("blaster-cover", arm, [14, 5, 18], [0, -20, 17], m.armor);
    k.cylinder("barrel", arm, 12, 8, [0, -28, 36], m.trim, FORWARD);
    k.cylinder("muzzle", arm, 2, 5, [0, -28, 43], m.light, FORWARD);
    return { length: 0, animate: () => {} };
};

export const WEAPON_BUILDERS: { [weaponId: string]: WeaponBuilder } = {
    default: armBlaster,
    plasma_cannon: plasmaRifle,
    fast_gun: rotaryGun,
    shotgun: doubleShotgun,
};
