#!/bin/sh
# Tạo DATABASE RIÊNG + ROLE RIÊNG cho từng microservice (database-per-service).
# Mỗi role chỉ sở hữu & kết nối được database của mình; PUBLIC bị thu hồi quyền
# CONNECT nên service này không mở được DB của service khác.
# Script chạy 1 lần duy nhất khi volume Postgres còn trống.
set -e

create_service_db() {
  svc="$1"        # vd: identity
  password="$2"   # mật khẩu role <svc>_svc
  role="${svc}_svc"
  db="${svc}_db"

  echo ">> Tạo role ${role} và database ${db}"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v pw="$password" <<EOSQL
CREATE ROLE ${role} LOGIN PASSWORD :'pw';
CREATE DATABASE ${db} OWNER ${role};
REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC;
GRANT CONNECT ON DATABASE ${db} TO ${role};
EOSQL

  # Bảng được tạo BỞI CHÍNH role của service -> service là chủ sở hữu dữ liệu.
  psql -v ON_ERROR_STOP=1 --username "$role" --dbname "$db" -f "/schemas/${svc}.sql"
  if [ -f "/schemas/${svc}.seed.sql" ]; then
    psql -v ON_ERROR_STOP=1 --username "$role" --dbname "$db" -f "/schemas/${svc}.seed.sql"
  fi
}

create_service_db identity "$IDENTITY_DB_PASSWORD"
create_service_db project  "$PROJECT_DB_PASSWORD"
create_service_db workflow "$WORKFLOW_DB_PASSWORD"
create_service_db report   "$REPORT_DB_PASSWORD"
create_service_db chatbot  "$CHATBOT_DB_PASSWORD"

echo ">> Đã tạo xong 5 database cho 5 microservice"
