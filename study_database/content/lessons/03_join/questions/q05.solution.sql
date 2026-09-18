-- 6 言語をすべて残すので language を左にした LEFT JOIN。
-- 「180 分以上」を WHERE に書くと長編の無い言語が落ちるので、条件は ON に足す。
SELECT l.name AS language, f.title
FROM language l
LEFT JOIN film f ON f.language_id = l.language_id AND f.length >= 180
ORDER BY l.name, f.title;
