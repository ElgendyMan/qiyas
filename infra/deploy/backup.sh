#!/usr/bin/env sh
# نسخة احتياطية يومية مع احتفاظ سبعة أيام (خطة التنفيذ 7.3)
# تُشغَّل من مجدول المزود مرة يوميًا بعد التحقق اليدوي الأول من الاستعادة
set -eu

# (P3 من تدقيق المراجعة) النسخة فيها بيانات المتقدمين: لا تُقرأ لأي مستخدم على السيرفر سوى من يشغّل النسخ.
# تُوضع قبل mkdir فترث كل ملفات النسخة (sql وtar.gz وcounts وmanifest) الإذن 600.
umask 077

# أدوات postgres من PATH، أو من توزيعة pgserver المضمّنة في بيئة الصندوق
if ! command -v pg_dump >/dev/null 2>&1; then
  for candidate in /home/z/.venv/lib/python*/site-packages/pgserver/pginstall/bin; do
    if [ -x "$candidate/pg_dump" ]; then PATH="$candidate:$PATH"; break; fi
  done
fi
command -v pg_dump >/dev/null 2>&1 || { echo "backup failed: pg_dump غير متاح"; exit 1; }

BACKUP_DIR="${BACKUP_DIR:-/var/backups/qiyas}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

# No pipe: dash has no pipefail, and a failed dump must fail the whole backup.
# (P3 من تدقيق المراجعة) فشل pg_dump في منتصف النسخ لا يترك ملفًا ناقصًا على القرص يبدو نسخة:
# يُمسح فورًا ثم يفشل النسخ كله — فلا يستعد أحد ملفًا مقطوعًا ظنًا أنه سليم.
SQL_PATH="$BACKUP_DIR/qiyas-$STAMP.sql"
pg_dump -f "$SQL_PATH" "$DATABASE_URL" || { rm -f "$SQL_PATH"; echo "backup failed: pg_dump (partial file removed)"; exit 1; }
gzip "$SQL_PATH"

# (المرحلة 4-و، ثم P1-10 من تدقيق الإنتاج) الملفات المرفوعة (شعارات وسِيَر) جزء من البيانات:
# تُنسخ مع القاعدة، وفشل الأرشفة يفشل النسخة كاملة (لا `|| true` يعلن النجاح بعد فشل صامت)،
# ومعها جرد عدد الملفات وحجمها وبصمة الأرشفة يُطابقها تمرين الاستعادة.
STORAGE_DIR="${STORAGE_DIR:-/var/lib/qiyas/storage}"
if [ -d "$STORAGE_DIR" ]; then
  FILE_DIRS=""
  [ -d "$STORAGE_DIR/logo" ] && FILE_DIRS="logo"
  [ -d "$STORAGE_DIR/cv" ] && FILE_DIRS="$FILE_DIRS cv"
  if [ -n "$FILE_DIRS" ]; then
    # shellcheck disable=SC2086 — عناصر منفصلة بلا اقتباس عمدًا
    tar -czf "$BACKUP_DIR/qiyas-files-$STAMP.tar.gz" -C "$STORAGE_DIR" $FILE_DIRS
    FILE_COUNT="$(tar -tzf "$BACKUP_DIR/qiyas-files-$STAMP.tar.gz" | grep -vc '/$' || true)"
    FILE_BYTES="$(du -sb "$BACKUP_DIR/qiyas-files-$STAMP.tar.gz" | cut -f1)"
    FILE_SHA="$(sha256sum "$BACKUP_DIR/qiyas-files-$STAMP.tar.gz" | cut -d' ' -f1)"
    {
      echo "files $FILE_COUNT"
      echo "bytes $FILE_BYTES"
      echo "sha256 $FILE_SHA"
    } > "$BACKUP_DIR/qiyas-files-$STAMP.manifest"
    find "$BACKUP_DIR" -name "qiyas-files-*.tar.gz" -mtime +7 -delete
    find "$BACKUP_DIR" -name "qiyas-files-*.manifest" -mtime +7 -delete
    echo "files backup done: qiyas-files-$STAMP.tar.gz ($FILE_COUNT files)"
  elif [ -z "$(ls -A "$STORAGE_DIR" 2>/dev/null)" ]; then
    # (تكامل compose الإنتاج) تخزين جديد فارغ تمامًا قبل أول شعار أو سيرة: لا ملفات لتُؤرشف فيُذكر ذلك
    # ولا يُعد فشلًا. أما مجلد فيه محتوى بلا logo/cv فهو شك في التخطيط يُعلن فشلًا (P1-10 فوق).
    echo "files backup skipped: storage empty (no uploads yet)"
  else
    echo "backup failed: STORAGE_DIR موجود بلا مجلدات logo/cv — لا يُعلن نجاح نسخة ملفات لم تُؤرشف" >&2
    exit 1
  fi
fi

# جرد النسخة: عدد صفوف الجداول الرئيسية وقت النسخ — به يطابق تمرين الاستعادة (لا القاعدة الحية التي لا تتوقف عن التغير)
psql "$DATABASE_URL" -tAc "SELECT 'companies', count(*) FROM companies
  UNION ALL SELECT 'staff_users', count(*) FROM staff_users
  UNION ALL SELECT 'candidates', count(*) FROM candidates
  UNION ALL SELECT 'tests', count(*) FROM tests
  UNION ALL SELECT 'test_questions', count(*) FROM test_questions
  UNION ALL SELECT 'invitations', count(*) FROM invitations
  UNION ALL SELECT 'test_links', count(*) FROM test_links
  UNION ALL SELECT 'attempts', count(*) FROM attempts
  UNION ALL SELECT 'attempt_answers', count(*) FROM attempt_answers
  UNION ALL SELECT 'pipeline_events', count(*) FROM pipeline_events
  UNION ALL SELECT 'files', count(*) FROM files
  UNION ALL SELECT 'email_log', count(*) FROM email_log
  UNION ALL SELECT 'audit_log', count(*) FROM audit_log" > "$BACKUP_DIR/qiyas-$STAMP.counts"

# (P1-04 من مراجعة الإنتاج) علامة الاكتمال آخر خطوة في التجميع: لا تُكتب إلا بعد اكتمال كل جزء (قاعدة وملفات
# وجرد) — والمراقب لا يعد النسخة ناجحة بها، فنسخة ناقصة (قاعدة بلا أرشيف ملفات أو بلا جرد) لا تظهر خضراء
touch "$BACKUP_DIR/qiyas-$STAMP.complete"

# (المرحلة 4-و) نسخة خارج الخادم إن ضُبط REMOTE (مجلد محمّل من مزود آخر): rsync مع حذف الستاليات؛
# فشله يفشل النسخ كله (بلا نسخة خارجية صامتة الفشل). بعد العلامة والجرد فتصل الحزمة كاملة (P1-04)
if [ -n "${REMOTE:-}" ]; then
  rsync -a --delete "$BACKUP_DIR"/ "$REMOTE"
  echo "offsite copy done: $REMOTE"
fi

find "$BACKUP_DIR" -name "qiyas-*.sql.gz" -mtime +7 -delete
find "$BACKUP_DIR" -name "qiyas-*.counts" -mtime +7 -delete
find "$BACKUP_DIR" -name "qiyas-*.complete" -mtime +7 -delete
echo "backup done: qiyas-$STAMP.sql.gz (retention 7 days)"
