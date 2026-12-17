FROM node:22-alpine

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY database/package.json database/
COPY backend/package.json backend/

RUN pnpm install --filter @abroad-aspirants/backend... --frozen-lockfile --ignore-scripts

COPY packages/shared ./packages/shared
COPY database ./database
COPY backend ./backend

RUN pnpm --filter @abroad-aspirants/shared build && pnpm --filter @abroad-aspirants/backend build

ENV NODE_ENV=production
ENV PORT=8000

EXPOSE 8000

CMD ["node", "backend/dist/server.js"]
