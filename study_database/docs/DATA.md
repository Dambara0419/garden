# Pagila のデータ実態

教材を書くとき・演習の答えを決めるときの根拠になる資料。
`make up` で立ち上がる DB を実際に調べて作っている。数字は 1 件ずつ数えた実測値。

## まず知っておくべき 5 つのこと

1. **データの期間は 2022 年から 2026 年 7 月**。貸出は 2022 年 2 月 14 日から、
   支払いは 2022 年 1 月 23 日から始まる。よく知られた古い Pagila は 2005 年〜2006 年だが、
   このダンプは日付が現代に移されている。「2005 年の売上」という問題は作れない。
2. **`store` に 500 行、`staff` に 1500 行あるが、実際に使われている店舗は `store_id` 1 と 2 だけ**。
   `customer` と `inventory` が参照する店舗は 2 つしかない。残りは参照されない行。
   店舗ごとの集計をするときは、内部結合なら自然に 2 店舗に絞られるが、
   `store` から外部結合すると 498 行の売上ゼロ店舗が出てくる。これは外部結合と
   「参照されていない行を探す」演習の良い題材になる。
3. **`payment` は月ごとに分割されたパーティションテーブル**。
   `payment_p2022_01` から `payment_p2026_07` まで 55 個の子テーブルを持つ。
   普段は親テーブル `payment` に問い合わせればよい。第 14 章の題材。
   （`pg_class` を `relname LIKE 'payment_p20%'` だけで数えると索引 116 個が混ざって 171 になる。
   `relkind = 'r'` で絞るか `pg_inherits` を見ること）
4. **`rental.return_date` は 241 行が NULL**。まだ返却されていないレンタル。
   NULL の扱いと外部結合の演習に使える。
5. **`payment` の外部キーは一部のパーティションにしか無い**。
   親テーブル `payment` 自体に外部キー制約は無く、子のうち 2022 年 1〜6 月の 6 個だけが
   `rental_id` `customer_id` `staff_id` の 3 本ずつ、計 18 本を持つ。
   残りの 49 個は何も守られていない。同じ列なのに守られている月と守られていない月がある、
   という実例として第 8 章で使える。

## 規模

| テーブル | 行数 | 中身 |
|---|---:|---|
| `actor` | 200 | 俳優 |
| `address` | 1,003 | 住所（顧客・店舗・従業員が共有） |
| `category` | 16 | 作品ジャンル |
| `city` | 600 | 市 |
| `country` | 109 | 国 |
| `customer` | 999 | 顧客 |
| `film` | 1,000 | 作品 |
| `film_actor` | 5,462 | 作品と俳優の対応（多対多） |
| `film_category` | 2,367 | 作品とジャンルの対応（多対多） |
| `film_embedding` | 1,000 | 作品説明のベクトル（pgvector の題材） |
| `inventory` | 4,581 | 店舗が持つ在庫 1 本 1 本 |
| `language` | 6 | 言語 |
| `payment` | 51,061 | 支払い（月ごとに 55 パーティション） |
| `rental` | 51,805 | 貸出 |
| `staff` | 1,500 | 従業員 |
| `store` | 500 | 店舗 |

## 値の範囲

| 列 | 最小 | 最大 |
|---|---|---|
| `rental.rental_date` | 2022-02-14 15:16:03+00 | 2026-07-28 22:25:29+00 |
| `rental.return_date` | 2022-05-25 22:55:21+00 | 2026-07-28 23:59:59+00 |
| `payment.payment_date` | 2022-01-23 13:03:52+00 | 2026-07-28 23:59:59+00 |
| `customer.create_date` | 2022-01-02 | 2026-05-29 |
| `payment.amount` | 0.00 | 11.99（平均 3.3482、0 円が 24 件） |
| `film.rental_rate` | 0.99 | 4.99 |
| `film.length` | 46 | 185 |

`film.rating` の内訳: G 178 / NC-17 210 / PG 194 / PG-13 223 / R 195。

`category.name`: Action, Animation, Children, Classics, Comedy, Documentary, Drama,
Family, Foreign, Games, Horror, Music, New, Sci-Fi, Sports, Travel

`language.name`: English, French, German, Italian, Japanese, Mandarin
（`language.name` は `text` 型で、末尾に空白は入らない。
古い Pagila では `character(20)` だったので空白埋めの例としてよく紹介されるが、
このダンプでは当てはまらない）

NULL の多い列: `rental.return_date` 241 件、`address.address2` 4 件、`staff.picture` 1500 件（全部）。
`customer.email` と `film.description` に NULL は無い。

## つながり方

```
country ─< city ─< address ─┬─< customer ─< rental >─ inventory >─ film ─< film_actor >─ actor
                            ├─< store                    │            └─< film_category >─ category
                            └─< staff ──────────────────┘            └── language
                                                 rental ─< payment
```

`payment` は `rental_id`・`customer_id`・`staff_id` を持つが、外部キー制約は付いていない。

### 外部キー一覧


- `address` FOREIGN KEY (city_id) REFERENCES city(city_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `city` FOREIGN KEY (country_id) REFERENCES country(country_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `customer` FOREIGN KEY (address_id) REFERENCES address(address_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `customer` FOREIGN KEY (store_id) REFERENCES store(store_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film` FOREIGN KEY (language_id) REFERENCES language(language_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film` FOREIGN KEY (original_language_id) REFERENCES language(language_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film_actor` FOREIGN KEY (film_id) REFERENCES film(film_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film_actor` FOREIGN KEY (actor_id) REFERENCES actor(actor_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film_category` FOREIGN KEY (category_id) REFERENCES category(category_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film_category` FOREIGN KEY (film_id) REFERENCES film(film_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `film_embedding` FOREIGN KEY (film_id) REFERENCES film(film_id) ON UPDATE CASCADE ON DELETE CASCADE
- `inventory` FOREIGN KEY (film_id) REFERENCES film(film_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `inventory` FOREIGN KEY (store_id) REFERENCES store(store_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `rental` FOREIGN KEY (inventory_id) REFERENCES inventory(inventory_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `rental` FOREIGN KEY (customer_id) REFERENCES customer(customer_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `rental` FOREIGN KEY (staff_id) REFERENCES staff(staff_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `staff` FOREIGN KEY (address_id) REFERENCES address(address_id) ON UPDATE CASCADE ON DELETE RESTRICT
- `staff` FOREIGN KEY (store_id) REFERENCES store(store_id)
- `store` FOREIGN KEY (address_id) REFERENCES address(address_id) ON UPDATE CASCADE ON DELETE RESTRICT

## 列の一覧


### `actor`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `actor_id` | `integer` | ○ | ○ | `nextval('actor_actor_id_seq'::regclass)` |
| `first_name` | `text` | ○ |  |  |
| `last_name` | `text` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `address`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `address_id` | `integer` | ○ | ○ | `nextval('address_address_id_seq'::regclass)` |
| `address` | `text` | ○ |  |  |
| `address2` | `text` |  |  |  |
| `district` | `text` | ○ |  |  |
| `city_id` | `integer` | ○ |  |  |
| `postal_code` | `text` |  |  |  |
| `phone` | `text` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `category`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `category_id` | `integer` | ○ | ○ | `nextval('category_category_id_seq'::regclass)` |
| `name` | `text` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `city`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `city_id` | `integer` | ○ | ○ | `nextval('city_city_id_seq'::regclass)` |
| `city` | `text` | ○ |  |  |
| `country_id` | `integer` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `country`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `country_id` | `integer` | ○ | ○ | `nextval('country_country_id_seq'::regclass)` |
| `country` | `text` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `customer`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `customer_id` | `integer` | ○ | ○ | `nextval('customer_customer_id_seq'::regclass)` |
| `store_id` | `integer` | ○ |  |  |
| `first_name` | `text` | ○ |  |  |
| `last_name` | `text` | ○ |  |  |
| `email` | `text` |  |  |  |
| `address_id` | `integer` | ○ |  |  |
| `activebool` | `boolean` | ○ |  | `true` |
| `create_date` | `date` | ○ |  | `CURRENT_DATE` |
| `last_update` | `timestamp with time zone` |  |  | `now()` |
| `active` | `integer` |  |  |  |
| `uuid` | `uuid` | ○ |  | `uuidv7()` |

### `film`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `film_id` | `integer` | ○ | ○ | `nextval('film_film_id_seq'::regclass)` |
| `title` | `text` | ○ |  |  |
| `description` | `text` |  |  |  |
| `release_year` | `year` |  |  |  |
| `language_id` | `integer` | ○ |  |  |
| `original_language_id` | `integer` |  |  |  |
| `rental_duration` | `smallint` | ○ |  | `3` |
| `rental_rate` | `numeric(4,2)` | ○ |  | `4.99` |
| `length` | `smallint` |  |  |  |
| `replacement_cost` | `numeric(5,2)` | ○ |  | `19.99` |
| `rating` | `mpaa_rating` |  |  | `'G'::mpaa_rating` |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |
| `special_features` | `text[]` |  |  |  |
| `fulltext` | `tsvector` | ○ |  |  |
| `length_hours` | `numeric(4,2)` |  |  | `round(((length)::numeric / 60.0), 2)` |

### `film_actor`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `actor_id` | `integer` | ○ | ○ |  |
| `film_id` | `integer` | ○ | ○ |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `film_category`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `film_id` | `integer` | ○ | ○ |  |
| `category_id` | `integer` | ○ | ○ |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `film_embedding`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `film_id` | `integer` | ○ | ○ |  |
| `embedding` | `vector(20)` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `inventory`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `inventory_id` | `integer` | ○ | ○ | `nextval('inventory_inventory_id_seq'::regclass)` |
| `film_id` | `integer` | ○ |  |  |
| `store_id` | `integer` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `language`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `language_id` | `integer` | ○ | ○ | `nextval('language_language_id_seq'::regclass)` |
| `name` | `text` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

### `payment`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `payment_id` | `integer` | ○ | ○ | `nextval('payment_payment_id_seq'::regclass)` |
| `customer_id` | `integer` | ○ |  |  |
| `staff_id` | `integer` | ○ |  |  |
| `rental_id` | `integer` | ○ |  |  |
| `amount` | `numeric(5,2)` | ○ |  |  |
| `payment_date` | `timestamp with time zone` | ○ | ○ |  |
| `uuid` | `uuid` | ○ |  | `uuidv7()` |

### `rental`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `rental_id` | `integer` | ○ | ○ | `nextval('rental_rental_id_seq'::regclass)` |
| `rental_date` | `timestamp with time zone` | ○ |  |  |
| `inventory_id` | `integer` | ○ |  |  |
| `customer_id` | `integer` | ○ |  |  |
| `return_date` | `timestamp with time zone` |  |  |  |
| `staff_id` | `integer` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |
| `uuid` | `uuid` | ○ |  | `uuidv7()` |

### `staff`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `staff_id` | `integer` | ○ | ○ | `nextval('staff_staff_id_seq'::regclass)` |
| `first_name` | `text` | ○ |  |  |
| `last_name` | `text` | ○ |  |  |
| `address_id` | `integer` | ○ |  |  |
| `email` | `text` |  |  |  |
| `store_id` | `integer` | ○ |  |  |
| `active` | `boolean` | ○ |  | `true` |
| `username` | `text` | ○ |  |  |
| `password` | `text` |  |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |
| `picture` | `bytea` |  |  |  |

### `store`

| 列 | 型 | NOT NULL | 主キー | 既定値 |
|---|---|:--:|:--:|---|
| `store_id` | `integer` | ○ | ○ | `nextval('store_store_id_seq'::regclass)` |
| `manager_staff_id` | `integer` | ○ |  |  |
| `address_id` | `integer` | ○ |  |  |
| `last_update` | `timestamp with time zone` | ○ |  | `now()` |

## 知っておくと演習が作りやすい点

- `film.fulltext` は `tsvector` 型で、`film_fulltext_trigger` が `title` と `description` から
  自動生成している。全文検索の題材になる。
- `film.special_features` は `text[]`。配列の演習に使える。
- `customer.uuid` は PostgreSQL 18 の `uuidv7()` が既定値。
- `film.rating` は `mpaa_rating` という ENUM 型。
- 既存のビュー: `actor_info`, `customer_list`, `film_list`, `nicer_but_slower_film_list`,
  `sales_by_film_category`, `sales_by_store`, `staff_list`。
  マテリアライズドビュー `rental_by_category` は **中身が空のまま**なので
  `REFRESH MATERIALIZED VIEW` の演習にちょうどよい。
- 既存の関数: `rewards_report`, `film_in_stock`, `film_not_in_stock`, `inventory_held_by_customer`,
  `inventory_in_stock`, `get_customer_balance`, `last_day`。第 12 章で中身を読む題材になる。

## 数字を確かめる方法

教材に「◯◯は 42 件」と書くときは必ず実際に数えること。

```
make sql q="SELECT count(*) FROM film WHERE rating = 'PG-13';"
```

