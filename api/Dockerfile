FROM docker.io/library/node:22-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./

FROM base AS build
RUN yarn install --immutable
COPY tsconfig.json ./
COPY src ./src
RUN yarn build

FROM base AS runtime
ENV NODE_ENV=production
RUN yarn workspaces focus --all --production && yarn cache clean --all
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
