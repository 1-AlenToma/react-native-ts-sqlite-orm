import {
  IDatabase,
  IDataBaseExtender,
  IId,
  Query
} from "./sql.wrapper.types";
import {
  Functions,
  StringBuilder
} from "./UsefullMethods";

export default class BulkSave<
  T,
  D extends string
> {
  quries: Query[];
  private dbContext: IDataBaseExtender<D>;
  private keys: string[];
  private tableName: D;
  constructor(
    dbContext: IDatabase<D>,
    keys: string[],
    tableName: D
  ) {
    this.dbContext = dbContext as any;
    this.keys = keys;
    this.tableName = tableName;
    this.quries = [];
  }

  private serializeValue(
    item: any,
    key: string,
    table: any,
    q: { parseble: boolean }
  ) {
    const column = table?.props.find((x: any) => x.columnName == key);
    let v = item[key] ?? null;

    if (Functions.isDate(v)) {
      v = v.toISOString();
    } else if (column && column.columnType === "JSON" && v) {
      v = JSON.stringify(v);
    }

    if (column && column.columnType === "BLOB") {
      q.parseble = false;
    }

    if (typeof v === "boolean") {
      v = v === true ? 1 : 0;
    }

    if (column && column.encryptionKey) {
      v = Functions.encrypt(v, column.encryptionKey);
    }

    return v;
  }

  insert(
    items: IId<D> | IId<D>[]
  ) {
    const itemArray = Array.isArray(items)
      ? items
      : [items];
    const table = this.dbContext.tables.find(
      x => x.tableName == this.tableName
    );
    itemArray.forEach(item => {
      const q = {
        sql: `INSERT INTO ${this.tableName} (`,
        args: [] as any[],
        parseble: true
      };
      const keys = Functions.getAvailableKeys(this.keys, item);
      keys.forEach((k, i) => {
        q.sql +=
          k + (i < keys.length - 1 ? "," : "");
      });
      q.sql += ") values(";
      keys.forEach((k, i) => {
        q.sql +=
          "?" + (i < keys.length - 1 ? "," : "");
      });
      q.sql += ")";

      keys.forEach((k: string, i) => {
        const column = table?.props.find(
          x =>
            x.columnName == k
        );
        let v = (item as any)[k] ?? null;
        if (Functions.isDate(v))
          v = v.toISOString();
        else if (
          column &&
          column.columnType === "JSON" &&
          v
        )
          v = JSON.stringify(v);
        if (column && column.columnType === "BLOB")
          q.parseble = false;
        if (typeof v === "boolean")
          v = v === true ? 1 : 0;
        if (column && column.encryptionKey)
          v = Functions.encrypt(v, column.encryptionKey);
        q.args.push(v);
      });

      this.quries.push(q);
    });
    return this;
  }

  insertOrUpdate(
    items: IId<D> | IId<D>[],
    ...columns: (keyof T | string)[]
  ) {
    const itemArray = Array.isArray(items) ? items : [items];
    const table = this.dbContext.tables.find(
      x => x.tableName == this.tableName
    );

    itemArray.forEach(item => {
      const availableKeys = Functions.getAvailableKeys(this.keys, item);

      // Always include "id" PLUS any extra columns passed in (deduplicated)
      const matchColumns: string[] = Array.from(
        new Set(["id", ...(columns as string[])])
      );

      // Build WHERE clause using id + extra columns
      const buildWhere = (argsTarget: any[], q: { parseble: boolean }) => {
        return matchColumns
          .map(col => {
            const val = this.serializeValue(item, col, table, q);
            if (val === null || val === undefined) {
              return `${col} IS NULL`;
            }
            argsTarget.push(val);
            return `${col} = ?`;
          })
          .join(" AND ");
      };

      // 1. UPDATE all available keys if row matching (id + ...columns) exists
      const updateKeys = availableKeys.filter(k => k !== "id");
      if (updateKeys.length > 0) {
        const updateQuery = {
          sql: `UPDATE ${this.tableName} SET `,
          args: [] as any[],
          parseble: true,
        };

        updateKeys.forEach((k, i) => {
          updateQuery.sql +=
            `${k} = ?` + (i < updateKeys.length - 1 ? ", " : "");
          updateQuery.args.push(
            this.serializeValue(item, k, table, updateQuery)
          );
        });

        updateQuery.sql += ` WHERE ${buildWhere(updateQuery.args, updateQuery)}`;
        this.quries.push(updateQuery);
      }

      // 2. INSERT all available keys if no row matched (id + ...columns)
      const insertKeys = availableKeys.filter(
        k => !(k === "id" && ((item as any).id === undefined || (item as any).id === null))
      );

      const insertQuery = {
        sql: `INSERT INTO ${this.tableName} (${insertKeys.join(", ")}) SELECT `,
        args: [] as any[],
        parseble: true,
      };

      insertKeys.forEach((k, i) => {
        insertQuery.sql += "?" + (i < insertKeys.length - 1 ? ", " : "");
        insertQuery.args.push(
          this.serializeValue(item, k, table, insertQuery)
        );
      });

      insertQuery.sql += ` WHERE NOT EXISTS (SELECT 1 FROM ${this.tableName} WHERE ${buildWhere(
        insertQuery.args,
        insertQuery
      )})`;

      this.quries.push(insertQuery);
    });

    return this;
  }

  update(
    items: IId<D> | IId<D>[]
  ) {
    const itemArray = Array.isArray(items)
      ? items
      : [items];
    const table = this.dbContext.tables.find(
      x => x.tableName == this.tableName
    );
    itemArray.forEach(item => {
      const q = {
        sql: `UPDATE ${this.tableName} SET `,
        args: [] as any[],
        parseble: true
      };
      const keys = Functions.getAvailableKeys(
        this.keys,
        item
      );
      keys.forEach((k, i) => {
        q.sql +=
          ` ${k}=? ` +
          (i < keys.length - 1 ? "," : "");
      });
      q.sql += " WHERE id=?";
      keys.forEach((k: string, i) => {
        const column = table?.props.find(
          x => x.columnName == k
        );
        let v = (item as any)[k] ?? null;
        if (Functions.isDate(v))
          v = v.toISOString();
        else if (
          column &&
          column.columnType === "JSON" &&
          v
        ) {
          v = JSON.stringify(v);
        }
        if (
          column &&
          column.columnType === "BLOB"
        )
          q.parseble = false;
        if (typeof v === "boolean")
          v = v === true ? 1 : 0;
        if (column && column.encryptionKey)
          v = Functions.encrypt(v, column.encryptionKey);
        q.args.push(v);
      });
      q.args.push(item.id);
      this.quries.push(q);
    });
    return this;
  }

  delete(
    items: IId<D> | IId<D>[]
  ) {
    const itemArray = Array.isArray(items) ? items : [items];
    itemArray.forEach(item => {
      const q = {
        sql: `DELETE FROM ${this.tableName} WHERE id = ?`,
        args: [item.id],
        parseble: true
      };
      this.quries.push(q);
    });
    return this;
  }

  async executeBatch() {
    await this.dbContext.executeRawSql(this.quries);
    const db = this.dbContext as IDataBaseExtender<D>;
    await db.triggerWatch([], "onBulkSave", undefined, this.tableName);
  }

  async execute(chunkSize = 500) {
    if (this.quries.length === 0) return;

    if (this.dbContext.db?.executeSql !== undefined) {
      const qs = [...this.quries.filter(x => !x.parseble)];
      const parseableQueries = this.quries.filter(x => x.parseble);
      const c = "?";
      const tempQuestionMark = "#questionMark";

      let currentBatch: string[] = [];

      const flushBatch = () => {
        if (currentBatch.length === 0) return;
        qs.push({
          sql: currentBatch
            .join(";\n")
            .replace(new RegExp(tempQuestionMark, "gmi"), c),
          args: [],
        });
        currentBatch = [];
      };

      for (const q of parseableQueries) {
        const s = new StringBuilder(q.sql);
        let argIdx = 0;

        while (s.indexOf(c) !== -1 && argIdx < q.args.length) {
          let value = q.args[argIdx++];

          if (Functions.isDefained(value) && typeof value === "string") {
            // 1. Escape single quotes so titles/URLs with ' don't break SQL
            value = value.replace(/'/g, "''");
            // 2. Protect literal ? characters inside values
            if (value.indexOf(c) !== -1) {
              value = value.replace(/\?/g, tempQuestionMark);
            }
            value = `'${value}'`;
          } else if (!Functions.isDefained(value)) {
            value = "NULL";
          }

          s.replaceIndexOf(c, value.toString());
        }

        currentBatch.push(s.toString());

        if (currentBatch.length >= chunkSize) {
          flushBatch();
        }
      }

      flushBatch();
      await this.dbContext.executeRawSql(qs);
    } else {
      await this.dbContext.executeRawSql(this.quries);
    }

    this.quries = [];
    const db = this.dbContext as IDataBaseExtender<D>;
    await db.triggerWatch([], "onBulkSave", undefined, this.tableName);
  }
}
