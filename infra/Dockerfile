# (المرحلة 5-ب) بناء متعدد المراحل: بناء الواجهة، وتشغيل بتبعيات إنتاج فقط
# ومستخدم غير جذري — لا أدوات تطوير ولا جذر في صورة التشغيل.
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
# القفل مع الصورة: التركيب من pnpm-lock.yaml كما هو (frozen) فلا تُحلّ الإصدارات وقت البناء
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json vitest.config.ts ./
COPY apps apps
COPY packages packages
COPY e2e/package.json e2e/package.json
# القفل مُلتزم: ما رفع إصدارًا لم يُقفل في CI لا يُبنى هنا أصلًا
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @qiyas/web build

FROM node:22-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps apps
COPY packages packages
COPY e2e/package.json e2e/package.json
# تبعيات الإنتاج وحدها
RUN pnpm install --frozen-lockfile --prod

# واجهة الإنتاج: nginx يحمل البناء داخل الصورة فلا يعتمد النشر على dist في المضيف
FROM nginx:alpine AS web
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infra/web.nginx.conf /etc/nginx/conf.d/default.conf

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# أوامر التشغيل تستدعي pnpm، وهو غير موجود في الصورة الأساسية
RUN npm install -g pnpm@10.34.9
RUN addgroup -S qiyas && adduser -S qiyas -G qiyas \
    && mkdir -p /app/storage /app/outbox /app/logs /state && chown -R qiyas:qiyas /app /state
# /app/logs: سجلا الخدمة والعامل (LOG_FILE) يقرؤهما المراقب على حجم logs؛ و/state لحالة تنبيهات المراقب —
# يُنشآن في الصورة بملكية qiyas حتى يرثهما الحجمان المسميان في compose؛ حجم جديد على مسار غير موجود في
# الصورة يُملكه root فلا يستطيع المستخدم غير الجذري الكتابة فيه
COPY --from=build --chown=qiyas:qiyas /app/apps/web/dist /app/apps/web/dist
COPY --from=deps --chown=qiyas:qiyas /app /app
USER qiyas
EXPOSE 8080
CMD ["pnpm", "--filter", "@qiyas/api", "start"]
