# PostgreSQL 学習環境
# 使い方を忘れたら make help

SHELL := /bin/bash
COMPOSE := docker compose
DB := $(COMPOSE) exec -T db
PSQL := $(DB) psql -U postgres -d study

.DEFAULT_GOAL := help

## ---------------------------------------------------------------- 基本操作

help: ## このヘルプを表示する
	@echo "PostgreSQL 学習環境"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "  学習アプリ  http://localhost:5173"
	@echo "  API         http://localhost:3000/api/health"
	@echo "  DB          postgres://postgres:postgres@localhost:5433/study"

up: ## 学習環境を起動する（初回は数分かかる）
	$(COMPOSE) up -d --build
	@echo ""
	@echo "起動しました。ブラウザで http://localhost:5173 を開いてください。"
	@echo "まだ表示されないときは 10 秒ほど待ってから再読み込みしてください。"

down: ## 停止する（データは残る）
	$(COMPOSE) down

restart: ## 再起動する
	$(COMPOSE) restart

ps: ## コンテナの状態を見る
	$(COMPOSE) ps

logs: ## ログを流し見する（Ctrl-C で抜ける）
	$(COMPOSE) logs -f --tail=100

logs-api: ## API のログだけ見る
	$(COMPOSE) logs -f --tail=100 api

open: ## ブラウザで学習アプリを開く
	@open http://localhost:5173 2>/dev/null || xdg-open http://localhost:5173

## ---------------------------------------------------------------- データベース

psql: ## psql に入る（コンテナ内の psql 18 を使う）
	$(COMPOSE) exec db psql -U postgres -d study

sql: ## SQL を 1 つ実行する  例: make sql q="SELECT count(*) FROM film;"
	@$(PSQL) -c "$(q)"

reset-data: ## Pagila と lab を初期状態に戻す（学習の進捗は残る）
	$(DB) bash /usr/local/bin/reset-data

nuke: ## すべて消してゼロから作り直す（進捗も消える）
	$(COMPOSE) down -v
	$(COMPOSE) up -d --build

pgweb: ## テーブルを眺める GUI を起動する（http://localhost:8081）
	$(COMPOSE) --profile tools up -d pgweb
	@echo "http://localhost:8081 を開いてください"

backup: ## 今の DB を db/backup.dump に保存する（第 14 章の題材）
	$(DB) pg_dump -U postgres -d study -Fc > db/backup.dump
	@ls -lh db/backup.dump

## ---------------------------------------------------------------- 教材

verify: ## 教材の模範解答とクイズが全部正しいか検証する
	$(COMPOSE) exec -T api npm run verify

verify-lesson: ## 1 章だけ検証する  例: make verify-lesson L=03_join
	$(COMPOSE) exec -T api npm run verify -- --lesson $(L)

## ---------------------------------------------------------------- 質問相手

tutor: ## 質問モードの Claude を起動する（教材は書き換えられない）
	@bash scripts/tutor.sh

## ---------------------------------------------------------------- 開発

install: ## api と web の依存を入れ直す
	$(COMPOSE) exec -T api npm install
	$(COMPOSE) exec -T web npm install

typecheck: ## api と web の型を検査する
	$(COMPOSE) exec -T api npm run typecheck
	$(COMPOSE) exec -T web npm run typecheck

.PHONY: help up down restart ps logs logs-api open psql sql reset-data nuke pgweb backup verify verify-lesson tutor install typecheck
