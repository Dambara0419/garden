-- 多対多は中間表で表す。両側への外部キーを持ち、その 2 列の組を主キーにする。
-- 組が主キーなので、同じ俳優を同じ作品に 2 回登録できない。
CREATE TABLE lab.mini_cast (
    film_title text    NOT NULL REFERENCES lab.mini_film (title),
    actor_no   integer NOT NULL REFERENCES lab.mini_actor (actor_no),
    PRIMARY KEY (film_title, actor_no)
);
