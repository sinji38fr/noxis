import {spawn} from 'node:child_process';
import {config} from './config.mjs';
import {ffmpeg} from './media.mjs';

// Détection d'objets (V2) : modèle YOLOX-Tiny (Megvii, licence Apache-2.0,
// poids COCO pré-entraînés téléchargés au build Docker, voir Dockerfile),
// inférence locale via onnxruntime-node, CPU uniquement pour l'instant.
// L'analyse ne tourne que sur l'image d'un événement de mouvement (V1),
// jamais en continu. Pour brancher un GPU plus tard : ajouter le provider
// 'cuda' devant 'cpu' dans createSession (image CUDA + runtime adapté),
// le reste du code ne change pas.

export const MODEL_INPUT = 416; // entrée carrée de YOLOX-Tiny
const STRIDES = [8, 16, 32];

// Classes COCO (ordre du modèle) avec traduction française pour les alertes.
export const COCO_CLASSES = [
  ['person', 'personne'], ['bicycle', 'vélo'], ['car', 'voiture'],
  ['motorcycle', 'moto'], ['airplane', 'avion'], ['bus', 'bus'],
  ['train', 'train'], ['truck', 'camion'], ['boat', 'bateau'],
  ['traffic light', 'feu de circulation'], ['fire hydrant', 'bouche d’incendie'],
  ['stop sign', 'panneau stop'], ['parking meter', 'parcmètre'],
  ['bench', 'banc'], ['bird', 'oiseau'], ['cat', 'chat'], ['dog', 'chien'],
  ['horse', 'cheval'], ['sheep', 'mouton'], ['cow', 'vache'],
  ['elephant', 'éléphant'], ['bear', 'ours'], ['zebra', 'zèbre'],
  ['giraffe', 'girafe'], ['backpack', 'sac à dos'], ['umbrella', 'parapluie'],
  ['handbag', 'sac à main'], ['tie', 'cravate'], ['suitcase', 'valise'],
  ['frisbee', 'frisbee'], ['skis', 'skis'], ['snowboard', 'snowboard'],
  ['sports ball', 'ballon'], ['kite', 'cerf-volant'],
  ['baseball bat', 'batte de baseball'], ['baseball glove', 'gant de baseball'],
  ['skateboard', 'skateboard'], ['surfboard', 'planche de surf'],
  ['tennis racket', 'raquette de tennis'], ['bottle', 'bouteille'],
  ['wine glass', 'verre à vin'], ['cup', 'tasse'], ['fork', 'fourchette'],
  ['knife', 'couteau'], ['spoon', 'cuillère'], ['bowl', 'bol'],
  ['banana', 'banane'], ['apple', 'pomme'], ['sandwich', 'sandwich'],
  ['orange', 'orange'], ['broccoli', 'brocoli'], ['carrot', 'carotte'],
  ['hot dog', 'hot-dog'], ['pizza', 'pizza'], ['donut', 'donut'],
  ['cake', 'gâteau'], ['chair', 'chaise'], ['couch', 'canapé'],
  ['potted plant', 'plante'], ['bed', 'lit'], ['dining table', 'table'],
  ['toilet', 'toilettes'], ['tv', 'télévision'], ['laptop', 'ordinateur portable'],
  ['mouse', 'souris'], ['remote', 'télécommande'], ['keyboard', 'clavier'],
  ['cell phone', 'téléphone'], ['microwave', 'micro-ondes'], ['oven', 'four'],
  ['toaster', 'grille-pain'], ['sink', 'évier'], ['refrigerator', 'réfrigérateur'],
  ['book', 'livre'], ['clock', 'horloge'], ['vase', 'vase'],
  ['scissors', 'ciseaux'], ['teddy bear', 'peluche'],
  ['hair drier', 'sèche-cheveux'], ['toothbrush', 'brosse à dents']
].map(([name, label]) => ({name, label}));

// Classes par défaut qui déclenchent l'alerte : ce qui bouge dehors et mérite
// une notification. Configurable via MOTION_OBJECT_CLASSES (noms anglais COCO
// ou libellés français, séparés par des virgules).
export const DEFAULT_OBJECT_CLASSES = ['person', 'car', 'bicycle', 'motorcycle', 'truck', 'bus', 'dog', 'cat'];

export function parseObjectClasses(input) {
  const wanted = String(input || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!wanted.length) return [...DEFAULT_OBJECT_CLASSES];
  const known = new Set();
  for (const value of wanted) {
    const match = COCO_CLASSES.find(c => c.name === value || c.label.toLowerCase() === value);
    if (match) known.add(match.name);
  }
  return known.size ? [...known] : [...DEFAULT_OBJECT_CLASSES];
}

// Décode la sortie brute YOLOX [1, N, 85] (cx, cy, w, h, objectness, 80
// classes) en détections dans les coordonnées de l'image d'origine.
// ratio = facteur letterbox (image redimensionnée / image d'origine).
export function decodeYolox(output, {inputSize = MODEL_INPUT, ratio = 1,
    imageWidth = inputSize, imageHeight = inputSize, minConfidence = 0.5} = {}) {
  const detections = [];
  if (!output?.length) return detections;
  const grids = [];
  for (const stride of STRIDES) {
    const size = inputSize / stride;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) grids.push([x, y, stride]);
  }
  const rows = Math.min(grids.length, Math.floor(output.length / 85));
  for (let i = 0; i < rows; i++) {
    const offset = i * 85;
    const objectness = output[offset + 4];
    let bestClass = -1, bestScore = 0;
    for (let c = 0; c < 80; c++) {
      const score = output[offset + 5 + c];
      if (score > bestScore) { bestScore = score; bestClass = c; }
    }
    const confidence = objectness * bestScore;
    if (bestClass < 0 || confidence < minConfidence) continue;
    const [gridX, gridY, stride] = grids[i];
    const cx = (output[offset] + gridX) * stride / ratio;
    const cy = (output[offset + 1] + gridY) * stride / ratio;
    const width = Math.exp(output[offset + 2]) * stride / ratio;
    const height = Math.exp(output[offset + 3]) * stride / ratio;
    const x = Math.max(0, Math.min(imageWidth, cx - width / 2));
    const y = Math.max(0, Math.min(imageHeight, cy - height / 2));
    const boxWidth = Math.max(0, Math.min(imageWidth - x, width));
    const boxHeight = Math.max(0, Math.min(imageHeight - y, height));
    if (boxWidth < 2 || boxHeight < 2) continue;
    const cls = COCO_CLASSES[bestClass];
    detections.push({
      class: cls.name, label: cls.label,
      confidence: Math.round(confidence * 1000) / 1000,
      box: {x: Math.round(x), y: Math.round(y),
        width: Math.round(boxWidth), height: Math.round(boxHeight)}
    });
  }
  return nms(detections);
}

// Plausibilité géométrique d'une boîte « personne » : debout ou assise,
// une personne est plus haute que large ou à peine plus large qu'haute.
// Une boîte immense ou très large et basse est un faux positif (zone de
// mouvement, meuble, décor) : elle ne doit ni déclencher l'alerte comme
// personne, ni être proposée à l'enrôlement Snowdrop.
export function personBoxPlausible(box, imageWidth, imageHeight, {
  maxRatio = config.motionPersonMaxRatio,
  maxArea = config.motionPersonMaxArea,
  minWidth = config.motionPersonMinWidth,
  minHeight = config.motionPersonMinHeight
} = {}) {
  const width = Number(box?.width), height = Number(box?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0
      || !imageWidth || !imageHeight) return {ok: false, reason: 'boîte vide'};
  if (width < minWidth || height < minHeight) {
    return {ok: false, reason: `trop petite (${Math.round(width)}x${Math.round(height)} px)`};
  }
  if (width / height > maxRatio) {
    return {ok: false, reason: `trop large (ratio largeur/hauteur ${(width / height).toFixed(2)} > ${maxRatio})`};
  }
  const area = (width * height) / (imageWidth * imageHeight);
  if (area > maxArea) {
    return {ok: false, reason: `trop grande (${Math.round(area * 100)} % de l'image > ${Math.round(maxArea * 100)} %)`};
  }
  return {ok: true, reason: ''};
}

function iou(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - x) * Math.max(0, bottom - y);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

// Suppression des doublons : par classe, on garde la meilleure confiance.
export function nms(detections, threshold = 0.45) {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept = [];
  for (const detection of sorted) {
    if (kept.some(other => other.class === detection.class && iou(other.box, detection.box) > threshold)) continue;
    kept.push(detection);
  }
  return kept;
}

// Prétraitement YOLOX : letterbox 416x416 (remplissage gris 114), BGR brut,
// aucune normalisation (le modèle attend des pixels 0-255), comme la démo
// officielle. ffmpeg fait le décodage JPEG et le redimensionnement.
export function preprocessJpeg(jpeg, {spawnImpl = spawn, inputSize = MODEL_INPUT, timeoutMs = 5000} = {}) {
  return new Promise((resolve, reject) => {
    let child, chunks = [], settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => { child?.kill(); finish(new Error('Prétraitement image trop long')); }, timeoutMs);
    timer.unref?.();
    try {
      child = spawnImpl(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
        '-i', 'pipe:0', '-frames:v', '1', '-an',
        '-vf', `scale=${inputSize}:${inputSize}:force_original_aspect_ratio=decrease,` +
          `pad=${inputSize}:${inputSize}:0:0:color=0x727272,format=bgr24`,
        '-f', 'rawvideo', 'pipe:1'],
        {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    } catch (error) { finish(error); return; }
    child.on('error', finish);
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.on('close', code => {
      const raw = Buffer.concat(chunks);
      if (code !== 0 || raw.length !== inputSize * inputSize * 3) {
        finish(new Error('Prétraitement image impossible'));
        return;
      }
      // HWC BGR -> CHW float32, ordre attendu par le modèle.
      const tensor = new Float32Array(inputSize * inputSize * 3);
      const plane = inputSize * inputSize;
      for (let i = 0; i < plane; i++) {
        tensor[i] = raw[i * 3];
        tensor[plane + i] = raw[i * 3 + 1];
        tensor[plane * 2 + i] = raw[i * 3 + 2];
      }
      finish(null, tensor);
    });
    child.stdin.end(jpeg);
  });
}

async function createSession(modelPath) {
  const ort = await import('onnxruntime-node');
  // CPU uniquement pour l'instant. GPU plus tard : ['cuda', 'cpu'] avec une
  // image CUDA et le runtime correspondant, sans changer le reste.
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all'
  });
  return {ort, session};
}

export class ObjectDetector {
  constructor({
    enabled = config.motionObjectsEnabled,
    modelPath = config.motionObjectModel,
    classes = config.motionObjectClasses,
    minConfidence = config.motionObjectMinConfidence,
    filter = config.motionObjectFilter,
    personLimits = {},
    sessionFactory = createSession,
    preprocessFn = preprocessJpeg,
    imageSizeFn,
    logger = console,
    now = Date.now
  } = {}) {
    this.enabled = enabled;
    this.modelPath = modelPath;
    this.classes = classes?.length ? classes : [...DEFAULT_OBJECT_CLASSES];
    this.minConfidence = minConfidence;
    this.filter = filter;
    this.personLimits = personLimits;
    this.sessionFactory = sessionFactory;
    this.preprocessFn = preprocessFn;
    this.imageSizeFn = imageSizeFn;
    this.logger = logger;
    this.now = now;
    this.runtime = null;
    this.loading = null;
    this.lastError = null;
    this.lastDetection = null;
  }

  async load() {
    if (this.runtime) return this.runtime;
    if (!this.loading) {
      this.loading = this.sessionFactory(this.modelPath)
        .then(runtime => { this.runtime = runtime; this.lastError = null; return runtime; })
        .catch(error => {
          this.loading = null;
          this.lastError = String(error.message || error).slice(0, 160);
          throw error;
        });
    }
    return this.loading;
  }

  // Analyse une image JPEG. Retourne {detections, wanted, inferenceMs} ou
  // null en cas d'échec (modèle absent, inférence impossible) : l'appelant
  // retombe alors sur le comportement V1, aucune alerte n'est perdue.
  async detect(jpeg) {
    if (!this.enabled || !jpeg?.length) return null;
    const started = this.now();
    try {
      const {ort, session} = await this.load();
      const size = this.imageSizeFn?.(jpeg) || {width: MODEL_INPUT, height: MODEL_INPUT};
      const ratio = Math.min(MODEL_INPUT / size.width, MODEL_INPUT / size.height);
      const tensorData = await this.preprocessFn(jpeg);
      const inputName = session.inputNames[0];
      const feeds = {[inputName]: new ort.Tensor('float32', tensorData, [1, 3, MODEL_INPUT, MODEL_INPUT])};
      const results = await session.run(feeds);
      const output = results[session.outputNames[0]]?.data;
      const detections = decodeYolox(output, {
        ratio, imageWidth: size.width, imageHeight: size.height,
        minConfidence: this.minConfidence
      });
      // Boîtes personne invraisemblables écartées des objets voulus :
      // pas d'alerte « personne », pas de proposition d'enrôlement.
      const rejected = [];
      const wanted = detections.filter(d => {
        if (!this.classes.includes(d.class)) return false;
        if (d.class !== 'person') return true;
        const verdict = personBoxPlausible(d.box, size.width, size.height, this.personLimits);
        if (!verdict.ok) rejected.push({...d, reason: verdict.reason});
        return verdict.ok;
      });
      const inferenceMs = this.now() - started;
      this.lastError = null;
      this.lastDetection = {
        at: new Date(this.now()).toISOString(),
        inferenceMs,
        objects: detections.map(d => ({class: d.class, label: d.label, confidence: d.confidence}))
      };
      return {detections, wanted, rejected, inferenceMs};
    } catch (error) {
      this.lastError = String(error.message || error).slice(0, 160);
      this.logger.warn?.(`Détection d'objets impossible (${error.message}), repli sur l'alerte mouvement`);
      return null;
    }
  }

  status() {
    return {
      enabled: this.enabled,
      loaded: !!this.runtime,
      model: 'yolox-tiny',
      classes: this.classes,
      minConfidence: this.minConfidence,
      filter: this.filter,
      personLimits: {
        maxRatio: this.personLimits.maxRatio ?? config.motionPersonMaxRatio,
        maxArea: this.personLimits.maxArea ?? config.motionPersonMaxArea,
        minWidth: this.personLimits.minWidth ?? config.motionPersonMinWidth,
        minHeight: this.personLimits.minHeight ?? config.motionPersonMinHeight
      },
      lastError: this.lastError,
      lastDetection: this.lastDetection
    };
  }
}
