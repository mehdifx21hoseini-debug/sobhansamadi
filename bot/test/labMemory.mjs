import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function memory(root) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(root+'/schema.sql','utf8').replace(
    'CREATE TABLE IF NOT EXISTS user_state (','CREATE TABLE IF NOT EXISTS user_state (blocked_at TEXT,'));
  const DB = {
    prepare(sql) {
      let args=[];
      return {
        bind(...values) { args=values; return this; },
        async first() { return db.prepare(sql).get(...args) || null; },
        async all() { return {results:db.prepare(sql).all(...args)}; },
        async run() {
          const info=db.prepare(sql).run(...args);
          return {meta:{changes:info.changes,last_row_id:info.lastInsertRowid}};
        }
      };
    },
    async batch(statements) { return Promise.all(statements.map(s=>s.run())); }
  };
  return {db,env:{DB}};
}

export function message(env,id,seq,text) {
  const sent=[];
  return {env,update:{update_id:seq},from:{id},chat:{id,type:'private'},message:{message_id:seq,text},sent,
    replyWithChatAction:async()=>{},reply:async value=>{sent.push(value);return {message_id:seq+1}}};
}
