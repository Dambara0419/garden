#!/usr/bin/env bash
# Pagila と練習用の lab スキーマを初期状態に戻す。
# 学習の進捗が入っている app スキーマには触らない。
# db コンテナの中で実行される（make reset-data から呼ばれる）。
set -euo pipefail

PSQL="psql -v ON_ERROR_STOP=1 --quiet -U ${POSTGRES_USER:-postgres} -d ${POSTGRES_DB:-study}"
INIT_DIR=/docker-entrypoint-initdb.d

echo "==> public と lab スキーマを作り直します（app スキーマは残します）"
$PSQL <<'SQL'
DROP SCHEMA IF EXISTS public CASCADE;
DROP SCHEMA IF EXISTS lab CASCADE;
CREATE SCHEMA public;
CREATE SCHEMA lab;
COMMENT ON SCHEMA lab IS '自分で自由にテーブルを作ってよい練習用スキーマ';
GRANT ALL ON SCHEMA public TO PUBLIC;
SQL

echo "==> 拡張を作り直します"
$PSQL -f "$INIT_DIR/00_extensions.sql"

echo "==> Pagila のスキーマを読み込みます"
$PSQL -f "$INIT_DIR/10_pagila_schema.sql"

echo "==> Pagila のデータを読み込みます（30 秒ほどかかります）"
gunzip -c "$INIT_DIR/20_pagila_data.sql.gz" | $PSQL

echo "==> 統計情報を更新します"
$PSQL -c 'ANALYZE;'

echo "==> 完了しました"
$PSQL -c "SELECT count(*) AS \"public のテーブル数\" FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';"
