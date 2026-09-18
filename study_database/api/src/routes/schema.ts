// ============================================================================
// GET /api/schema … エディタの補完とサイドバーに出すテーブル一覧
//
// システムカタログ（pg_class / pg_attribute / pg_constraint）を 1 回引くだけで
// SchemaInfo をまるごと組み立てる。PostgreSQL 側で json にしてしまうので、
// TypeScript 側は JSON.parse するだけで済む。
//
// payment は 171 個の子テーブルを持つパーティションテーブル。
// 子テーブル（payment_p2022_01 など）は数が多すぎて邪魔なので出さず、
// 親の payment に kind: 'partitioned' を付けて示す。
// ============================================================================

import { Hono } from 'hono';
import { query } from '../db.js';
import type { SchemaInfo } from '../types.js';

const router = new Hono();

/** カタログはめったに変わらないので 30 秒間は前の結果を使い回す */
const CACHE_MS = 30_000;

let cache: { info: SchemaInfo; fetchedAt: number } | null = null;

const SCHEMA_QUERY = `
WITH schemas(name, sort) AS (
    VALUES ('public', 1), ('lab', 2), ('app', 3)
),
-- 対象のテーブル・ビュー。パーティションの子テーブルはここで除く
target AS (
    SELECT c.oid,
           n.nspname AS schema_name,
           c.relname AS table_name,
           c.relkind,
           obj_description(c.oid, 'pg_class') AS comment,
           CASE WHEN c.relkind = 'p'
                -- パーティションの親には行が入っていないので子の推定値を足す
                THEN (SELECT coalesce(sum(GREATEST(child.reltuples, 0)), 0)
                        FROM pg_inherits i
                        JOIN pg_class child ON child.oid = i.inhrelid
                       WHERE i.inhparent = c.oid)
                ELSE GREATEST(c.reltuples, 0)
           END AS row_estimate
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN schemas s ON s.name = n.nspname
     WHERE c.relkind IN ('r', 'v', 'm', 'p')
       AND NOT c.relispartition
),
-- 列。主キーかどうかは pg_index の indisprimary を見る
cols AS (
    SELECT a.attrelid,
           json_agg(json_build_object(
               'name', a.attname,
               'dataType', format_type(a.atttypid, a.atttypmod),
               'notNull', a.attnotnull,
               'isPrimaryKey', EXISTS (SELECT 1 FROM pg_index x
                                        WHERE x.indrelid = a.attrelid
                                          AND x.indisprimary
                                          AND a.attnum = ANY (x.indkey))
           ) ORDER BY a.attnum) AS columns
      FROM pg_attribute a
      JOIN target t ON t.oid = a.attrelid
     WHERE a.attnum > 0 AND NOT a.attisdropped
     GROUP BY a.attrelid
),
-- 外部キー。conkey / confkey は列番号の配列なので列名に直す
fks AS (
    SELECT con.conrelid,
           json_agg(json_build_object(
               'columns', (SELECT json_agg(att.attname ORDER BY k.ord)
                             FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                             JOIN pg_attribute att ON att.attrelid = con.conrelid
                                                  AND att.attnum = k.attnum),
               'refTable', CASE WHEN refns.nspname = t.schema_name
                                THEN ref.relname
                                ELSE refns.nspname || '.' || ref.relname END,
               'refColumns', (SELECT json_agg(att.attname ORDER BY k.ord)
                                FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
                                JOIN pg_attribute att ON att.attrelid = con.confrelid
                                                     AND att.attnum = k.attnum)
           ) ORDER BY con.conname) AS foreign_keys
      FROM pg_constraint con
      JOIN target t ON t.oid = con.conrelid
      JOIN pg_class ref ON ref.oid = con.confrelid
      JOIN pg_namespace refns ON refns.oid = ref.relnamespace
     WHERE con.contype = 'f'
     GROUP BY con.conrelid
),
per_schema AS (
    SELECT t.schema_name,
           json_agg(json_build_object(
               'name', t.table_name,
               'kind', CASE t.relkind WHEN 'r' THEN 'table'
                                      WHEN 'v' THEN 'view'
                                      WHEN 'm' THEN 'matview'
                                      WHEN 'p' THEN 'partitioned' END,
               'comment', t.comment,
               'rowEstimate', t.row_estimate::bigint,
               'columns', coalesce(c.columns, '[]'::json),
               'foreignKeys', coalesce(f.foreign_keys, '[]'::json)
           ) ORDER BY t.table_name) AS tables
      FROM target t
      LEFT JOIN cols c ON c.attrelid = t.oid
      LEFT JOIN fks f ON f.conrelid = t.oid
     GROUP BY t.schema_name
)
-- テーブルが 1 つも無いスキーマ（最初の lab）も空のまま出す
SELECT json_build_object('schemas', (
           SELECT json_agg(json_build_object(
                      'name', s.name,
                      'tables', coalesce(p.tables, '[]'::json)
                  ) ORDER BY s.sort)
             FROM schemas s
             LEFT JOIN per_schema p ON p.schema_name = s.name
       ))::text AS info
`;

router.get('/', async (c) => {
  const now = Date.now();
  if (cache !== null && now - cache.fetchedAt < CACHE_MS) {
    return c.json(cache.info);
  }
  const rows = await query<{ info: string }>(SCHEMA_QUERY);
  const info = JSON.parse(rows[0]?.info ?? '{"schemas":[]}') as SchemaInfo;
  cache = { info, fetchedAt: now };
  return c.json(info);
});

export default router;
