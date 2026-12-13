#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$PROJECT_ROOT"

# Восстановление БД из бэкапа.
# Поддерживает:
#   backup_*.sql.gz.gpg  — новый зашифрованный бэкап (GPG AES-256)
#   backup_*.sql.gz      — старый незашифрованный бэкап
#   *.dump               — старый custom-format pg_dump

if [ -z "${1:-}" ]; then
  echo "Использование: $0 <путь_к_файлу_бэкапа>"
  echo "Пример: $0 /home/deploy/backups/backup_2026-12-13_18-00-00.sql.gz.gpg"
  exit 1
fi

BACKUP_FILE="$1"
DB_NAME="${DB_NAME:-useful_pedagogue}"
DB_USER="${DB_USER:-pedagogue}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Ошибка: файл $BACKUP_FILE не найден."
  exit 1
fi

if [ -f "$PROJECT_ROOT/.env.backup" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$PROJECT_ROOT/.env.backup"
  set +a
fi

echo "⚠️  ВНИМАНИЕ: это перезапишет текущую базу данных '$DB_NAME'!"
read -p "Вы уверены, что хотите продолжить? (y/N): " confirm
if [[ "$confirm" != [yY] && "$confirm" != [yY][eE][sS] ]]; then
  echo "Отменено."
  exit 0
fi

PASS_FILE=""
DECRYPTED_FILE=""

cleanup() {
  [ -n "$PASS_FILE" ] && rm -f "$PASS_FILE"
  [ -n "$DECRYPTED_FILE" ] && rm -f "$DECRYPTED_FILE"
  docker compose start backend >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "[restore] Восстановление из $BACKUP_FILE..."

# Backend держит соединения с БД — dropdb без остановки не пройдёт.
# Гарантируем запуск обратно, даже если восстановление упадёт.
echo "[restore] Останавливаем backend..."
docker compose stop backend

docker compose exec -T postgres dropdb -U "$DB_USER" --if-exists "$DB_NAME"
docker compose exec -T postgres createdb -U "$DB_USER" "$DB_NAME"

restore_sql() {
  docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1
}

case "$BACKUP_FILE" in
  *.gpg)
    if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
      read -rsp "Пароль шифрования бэкапа: " BACKUP_ENCRYPTION_PASSPHRASE
      echo
    fi

    command -v gpg >/dev/null 2>&1 || {
      echo "Ошибка: gpg не найден."
      exit 1
    }

    PASS_FILE="$(mktemp)"
    chmod 600 "$PASS_FILE"
    printf '%s' "$BACKUP_ENCRYPTION_PASSPHRASE" > "$PASS_FILE"

    DECRYPTED_FILE="$(mktemp --suffix=.sql.gz)"
    gpg --batch --yes --pinentry-mode loopback \
      --decrypt --passphrase-file "$PASS_FILE" \
      --output "$DECRYPTED_FILE" "$BACKUP_FILE"

    gzip -dc "$DECRYPTED_FILE" | restore_sql
    ;;
  *.gz)
    gzip -dc "$BACKUP_FILE" | restore_sql
    ;;
  *.dump)
    docker compose exec -T postgres pg_restore -U "$DB_USER" -d "$DB_NAME" < "$BACKUP_FILE"
    ;;
  *.sql)
    restore_sql < "$BACKUP_FILE"
    ;;
  *)
    echo "Ошибка: неизвестный формат бэкапа. Ожидается .sql.gz.gpg, .sql.gz, .dump или .sql."
    exit 1
    ;;
esac

echo "[restore] База данных '$DB_NAME' успешно восстановлена."
