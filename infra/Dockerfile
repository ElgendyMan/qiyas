# بناء الحزم في مرحلة، وتشغيل خفيف في مرحلة ثانية
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
# القفل مع الصورة: التركيب من pnpm-lock.yaml كما هو (frozen) فلا تُحلّ الإصدارات وقت البناء
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json vitest.config.ts ./
COPY apps apps
COPY packages packages
COPY e2e/package.json e2e/package.json
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @qiyas/web build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable
COPY --from=build /app ./
EXPOSE 8080
CMD ["pnpm", "--filter", "@qiyas/api", "start"]
