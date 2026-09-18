-- 表の権限とスキーマの権限は別物。両方いる。
GRANT USAGE ON SCHEMA lab TO apprentice;
GRANT SELECT ON lab.weekly_report TO apprentice;
