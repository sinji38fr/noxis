FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates tzdata curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor ./vendor
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# onnxruntime-node embarque les binaires de toutes les plateformes : on ne
# garde que Linux pour l'architecture de l'image (CPU uniquement).
ARG TARGETARCH
RUN case "$TARGETARCH" in \
      amd64) keep=x64 ;; \
      arm64) keep=arm64 ;; \
      *) keep=x64 ;; \
    esac && \
    find node_modules/onnxruntime-node/bin -mindepth 2 -maxdepth 2 ! -name linux -exec rm -rf {} + && \
    find node_modules/onnxruntime-node/bin/napi-v6/linux -mindepth 1 -maxdepth 1 ! -name "$keep" -exec rm -rf {} +
# Modèle de détection d'objets YOLOX-Tiny (Megvii, licence Apache-2.0,
# poids COCO) : téléchargé au build, URL épinglée, intégrité vérifiée.
RUN mkdir -p models && \
    curl -fsSL -o models/yolox_tiny.onnx \
      https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.onnx && \
    echo "427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7  models/yolox_tiny.onnx" | sha256sum -c - && \
    apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
COPY VERSION ./VERSION
COPY *.mjs ./
COPY public ./public
ENV NODE_ENV=production LISTEN_HOST=0.0.0.0 FTP_LISTEN_HOST=0.0.0.0 FFMPEG_PATH=/usr/bin/ffmpeg PORT=8787
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787 2121 50000-50009
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node --input-type=module -e "import {config} from './config.mjs';fetch('http://127.0.0.1:'+config.port+config.basePath+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
