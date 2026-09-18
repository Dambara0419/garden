FROM node:22-alpine

WORKDIR /app

# 依存だけ先に入れる。src の変更でここが再実行されないようにするため
COPY package.json ./
RUN npm install

# src と content は docker-compose.yml から bind mount される
CMD ["npm", "run", "dev"]
