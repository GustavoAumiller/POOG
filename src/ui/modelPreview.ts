import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { ModelParts } from "../entities/modelParts";
import { WEAPON_BUILDERS, weaponMaterials } from "../entities/weaponModel";
import { ICON_BUILDERS, iconMaterials } from "./iconModels";

/**
 * Miniaturas 3D para os cards de upgrade: armas e ícones (vida e velocidade).
 * Renderiza o modelo numa cena separada e fora da tela, e guarda o resultado como PNG.
 * Cada modelo é renderizado uma única vez.
 *
 * O Babylon compila os shaders de forma assíncrona: um render logo após criar a cena
 * sai vazio. Por isso esperamos a cena ficar pronta (whenReadyAsync) antes de desenhar,
 * e os modelos são renderizados um de cada vez.
 */

const SIZE = 256;
const cache = new Map<string, Promise<string | null>>();
let engine: Engine | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getEngine(): Engine {
    if (!engine) {
        const canvas = document.createElement("canvas");
        canvas.width = SIZE;
        canvas.height = SIZE;
        engine = new Engine(canvas, true, {
            alpha: true,
            premultipliedAlpha: false,
            preserveDrawingBuffer: true,
        });
    }
    return engine;
}

async function renderPreview(modelId: string): Promise<string | null> {
    const isIcon = modelId in ICON_BUILDERS;
    const build = ICON_BUILDERS[modelId] ?? WEAPON_BUILDERS[modelId];
    if (!build) return null;

    const eng = getEngine();
    const scene = new Scene(eng);
    scene.clearColor = new Color4(0, 0, 0, 0);

    try {
        // Mesma montagem de WeaponOrbit.createWeapon, sem a órbita: modelo parado, de perfil.
        const k = new ModelParts(scene, `preview-${modelId}`);
        const aim = new TransformNode(`preview-${modelId}-aim`, scene);
        const body = k.pivot("body", aim);
        const materials = isIcon ? iconMaterials(scene) : weaponMaterials(scene, modelId);
        const built = build(k, body, materials);
        body.position.z = -built.length / 2;
        k.mergeAllPivots();
        // Primeiro quadro: aplica o contorno e a pose de repouso (sem disparo).
        built.animate({ deltaSeconds: 0, elapsed: 0, kick: 0, fired: false });

        // Câmera de 3/4 olhando o modelo de lado; ele fica centrado na origem.
        const camera = new ArcRotateCamera("preview-cam", 0, 1.25, 150, Vector3.Zero(), scene);
        camera.fov = 0.6;

        new HemisphericLight("preview-hemi", new Vector3(0, 1, 0), scene).intensity = 1.1;
        new DirectionalLight("preview-sun", new Vector3(-1, -2, 1), scene).intensity = 1.6;

        await scene.whenReadyAsync();

        eng.beginFrame();
        scene.render();
        eng.endFrame();

        return eng.getRenderingCanvas()?.toDataURL("image/png") ?? null;
    } finally {
        scene.dispose();
    }
}

/**
 * PNG (data URL) do modelo de uma arma ou de um ícone, ou null se não existe.
 * Chamadas repetidas reaproveitam o mesmo resultado; pode ser chamada antes de a tela aparecer.
 */
export function modelPreview(modelId: string): Promise<string | null> {
    let result = cache.get(modelId);
    if (!result) {
        // Enfileira: um modelo por vez, para não disputar a mesma engine.
        result = queue.then(() => renderPreview(modelId)).catch((error) => {
            console.warn(`Não foi possível gerar a miniatura de "${modelId}"`, error);
            return null;
        });
        queue = result;
        cache.set(modelId, result);
    }
    return result;
}
