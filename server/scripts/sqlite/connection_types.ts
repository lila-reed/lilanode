/** SQLite 写入语句的结果。 */
export interface SqliteWriteResult {
  /** 本次语句直接影响的记录数。 */
  changes: number;
  /** 自增主键的最后插入编号。 */
  lastInsertRowid: number | bigint;
}

/** SQLite 预编译语句需要的最小操作集合。 */
interface SqliteStatement {
  /** 查询首行。 */
  get(...parameters: Array<string | number | null>): unknown;
  /** 查询全部结果。 */
  all(...parameters: Array<string | number>): unknown[];
  /** 执行写入。 */
  run(...parameters: Array<string | number | null>): SqliteWriteResult;
}

/** SQLite 连接需要的最小操作集合。 */
export interface SqliteDatabase {
  /** 执行固定脚本。 */
  exec(sql: string): void;
  /** 编译参数化语句。 */
  prepare(sql: string): SqliteStatement;
  /** 关闭连接。 */
  close(): void;
}
