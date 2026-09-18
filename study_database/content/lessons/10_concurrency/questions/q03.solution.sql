-- この接続が以後始めるトランザクションの既定を変える。
-- LOCAL を付けないのは、今のトランザクションが終わった後にも残ってほしいため。
SET default_transaction_isolation = 'repeatable read';
