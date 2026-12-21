FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts && mkdir /data && chown node:node /data
COPY *.ts smoke.mjs cases.tsv review.html review.js ./
RUN npm run check && npm test && node smoke.mjs
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/data/care.sqlite MODE=dry KILL_SWITCH=on
USER node
EXPOSE 8080
CMD ["node","service.ts"]
