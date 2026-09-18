// PostgreSQL が返したエラーを学習者に分かる形で出す。
// エラーメッセージそのものが学習材料なので、丸めたり言い換えたりせずそのまま見せて、
// 「このエラーは何を意味するか」を SQLSTATE から補うだけにする。

import type { PgError } from '../types';

type Props = {
  error: PgError;
  /** 見出しを変えたいとき。既定は「エラー」 */
  title?: string;
};

export default function ErrorMessage({ error, title = 'エラー' }: Props) {
  const note = error.code === undefined ? undefined : SQLSTATE_NOTES[error.code];

  return (
    <div className="pg-error" role="alert">
      <div className="pg-error-head">
        {/* 色だけに意味を持たせないよう、記号と文字も添える */}
        <span className="pg-error-mark">✕</span>
        <span className="small muted">{title}</span>
        {error.code !== undefined && (
          <span className="pg-error-code" title="SQLSTATE（エラーの種類を表す 5 桁のコード）">
            SQLSTATE {error.code}
            {note !== undefined && ` ${note.name}`}
          </span>
        )}
      </div>

      <p className="pg-error-message">{error.message}</p>

      {(error.detail !== undefined || error.hint !== undefined || error.position !== undefined) && (
        <dl>
          {error.detail !== undefined && (
            <>
              <dt>詳細</dt>
              <dd>{error.detail}</dd>
            </>
          )}
          {error.hint !== undefined && (
            <>
              <dt>ヒント</dt>
              <dd>{error.hint}</dd>
            </>
          )}
          {error.position !== undefined && (
            <>
              <dt>位置</dt>
              <dd>{error.position} 文字目</dd>
            </>
          )}
          {error.statementIndex !== undefined && (
            <>
              <dt>文</dt>
              <dd>{error.statementIndex + 1} 番目の文</dd>
            </>
          )}
        </dl>
      )}

      {note !== undefined && <p className="pg-error-note">{note.note}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- SQLSTATE の補足

type SqlStateNote = {
  /** PostgreSQL が付けている英語の名前 */
  name: string;
  /** 学習者向けの短い説明 */
  note: string;
};

/**
 * よく出る SQLSTATE の日本語の補足。
 * ここに無いコードは補足なしでメッセージだけを出す（変な推測をしない）。
 * 一覧: https://www.postgresql.org/docs/18/errcodes-appendix.html
 */
const SQLSTATE_NOTES: Record<string, SqlStateNote> = {
  '42P01': {
    name: 'undefined_table',
    note: 'その名前のテーブル（またはビュー）が見つからない。綴りの間違いか、スキーマの指定漏れが多い。lab や app のテーブルは lab.orders のようにスキーマを付ける。',
  },
  '42703': {
    name: 'undefined_column',
    note: 'その名前の列が無い。綴りの間違いのほか、結合していないテーブルの列を書いている場合もある。GROUP BY で集約した後は、集約に使った列か集約関数しか書けない点にも注意。',
  },
  '42601': {
    name: 'syntax_error',
    note: 'SQL の文法が壊れている。カンマや括弧の過不足、キーワードの綴り、句の順序（SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY）を確かめる。位置が示されていればそこから手前を見る。',
  },
  '23505': {
    name: 'unique_violation',
    note: '一意制約（主キーや UNIQUE）と同じ値を入れようとした。すでに同じ値の行がある。入れ直したいなら ON CONFLICT を使うか、先に消す。',
  },
  '23503': {
    name: 'foreign_key_violation',
    note: '外部キーの参照先が無い。子の行を入れる前に親の行を入れる、または親を消す前に子を消す。詳細の行に、どの制約のどの値かが出ている。',
  },
  '22P02': {
    name: 'invalid_text_representation',
    note: '文字列をその型に変換できなかった。整数の列に \'abc\' を入れた、日付として読めない文字列を渡した、などが典型。値の形か、比較している列の型を確かめる。',
  },
  '57014': {
    name: 'query_canceled',
    note: 'statement_timeout（この環境では 5 秒）を超えたので打ち切られた。結合の条件が抜けて直積になっていないか、絞り込みが効いているかを疑う。EXPLAIN で実行計画を見ると原因が分かることが多い。',
  },
  '23502': {
    name: 'not_null_violation',
    note: 'NOT NULL の列に NULL を入れようとした。その列を INSERT の列並びに入れ忘れているか、既定値が無い。',
  },
  '23514': {
    name: 'check_violation',
    note: 'CHECK 制約に反する値を入れようとした。制約名から、その表にどんな条件が付いているかを確かめる。',
  },
  '42883': {
    name: 'undefined_function',
    note: 'その名前・その引数の型の関数（または演算子）が無い。綴りのほか、引数の型が合っていない場合も出る。明示的にキャストすると通ることがある。',
  },
  '42P07': {
    name: 'duplicate_table',
    note: '同じ名前のテーブルがすでにある。作り直すなら DROP TABLE してから、または CREATE TABLE IF NOT EXISTS を使う。',
  },
  '42702': {
    name: 'ambiguous_column',
    note: '同じ名前の列が複数のテーブルにあって、どちらか決められない。film.film_id のようにテーブル名を付けて書く。',
  },
  '42804': {
    name: 'datatype_mismatch',
    note: '型が合っていない。UNION の左右で列の型が違う、WHERE の比較の左右が違う型、といった場合に出る。',
  },
  '21000': {
    name: 'cardinality_violation',
    note: '1 つの値を返すはずの副問い合わせが複数行を返した。= の右に書いた副問い合わせなら IN に変えるか、副問い合わせ側を 1 行に絞る。',
  },
  '40001': {
    name: 'serialization_failure',
    note: '同時に走った別のトランザクションと衝突して直列化できなかった。REPEATABLE READ や SERIALIZABLE ではこれが起きうるので、アプリ側でやり直す前提で書く（第 10 章）。',
  },
  '40P01': {
    name: 'deadlock_detected',
    note: '2 つのトランザクションが互いのロックを待ち合って進めなくなった。PostgreSQL が片方を中断した。ロックを取る順序を揃えると避けられる（第 10 章）。',
  },
  '55P03': {
    name: 'lock_not_available',
    note: 'ロックが取れなかった。別の接続がその行や表を握ったまま。lock_timeout を超えたか、NOWAIT を付けている。',
  },
  '42501': {
    name: 'insufficient_privilege',
    note: 'その操作をする権限が無い。対象のスキーマやテーブルの所有者と付与されている権限を確かめる（第 12 章）。',
  },
};
