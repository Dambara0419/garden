-- 学習環境で使う拡張。Pagila 本体が必要とする vector 拡張は
-- 10_pagila_schema.sql の中で自分で CREATE EXTENSION するのでここには書かない。

-- 第 11 章「インデックスと実行計画」で、実行されたクエリの統計を見るために使う
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- 第 9 章「データ型と PostgreSQL 固有機能」であいまい検索の題材にする
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 第 9 章で UUID やハッシュを扱うときに使う
CREATE EXTENSION IF NOT EXISTS pgcrypto;
