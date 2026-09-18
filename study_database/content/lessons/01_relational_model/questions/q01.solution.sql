-- LIMIT は「何行で打ち切るか」を決めるだけで、どの行を残すかは並べ方が決める。
-- 並べ方を書かなければ、上から 5 行どころか、どの 5 行が来るかも決まらない。
-- 185 分の作品は 10 本あるので length だけでは 5 本に絞れない。題名で決着を付ける。
SELECT title, length
FROM film
ORDER BY length DESC, title
LIMIT 5;
