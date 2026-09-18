-- 残っていたのは直列化異常。どのレベルでも起きないのは SERIALIZABLE だけ。
-- LOCAL を付けないのは、バッチが以後始めるトランザクションに残ってほしいため。
SET default_transaction_isolation = 'serializable';
