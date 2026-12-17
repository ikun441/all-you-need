import { mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dataDir } from './storage.mjs';
const root = join(dataDir, 'results');
function key(value) { if (!/^(task|run)_[a-z0-9]{8,64}$/.test(value || '')) throw Object.assign(new Error('结果标识无效'), {code:'INVALID_RESULT_ID',statusCode:400}); return value; }
export async function saveResult(taskId, runId, value) {
  const dir = join(root, key(taskId)); await mkdir(dir, {recursive:true, mode:0o700});
  const path = join(dir, key(runId)+'.json'); const temp = path+'.tmp';
  await writeFile(temp, JSON.stringify(value), {mode:0o600}); await rename(temp,path);
}
export async function loadResult(taskId, runId) {
  try { return JSON.parse(await readFile(join(root,key(taskId),key(runId)+'.json'),'utf8')); }
  catch (error) { if(error.code==='ENOENT') throw Object.assign(new Error('任务尚无已保存的执行结果'),{code:'RESULT_NOT_FOUND',statusCode:404}); throw error; }
}
export function resultPage(result, {offset=0,limit=100}={}) {
  offset=Number(offset); limit=Number(limit);
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>1000) throw Object.assign(new Error('offset 需为非负整数，limit 需为 1–1000'),{code:'INVALID_PAGINATION',statusCode:400});
  const items=Array.isArray(result.data)?result.data:Array.isArray(result.data?.items)?result.data.items:null;
  const {data,...meta}=result;
  return items?{...meta,total:items.length,offset,limit,hasMore:offset+limit<items.length,items:items.slice(offset,offset+limit)}:{...meta,total:1,offset,limit,hasMore:false,data};
}
function csvCell(value) { let text=typeof value==='object'?JSON.stringify(value):String(value??'');if(/^[\t\r\n =+@-]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'; }
export function resultCsv(result) {
  const items=Array.isArray(result.data)?result.data:Array.isArray(result.data?.items)?result.data.items:[result.data];
  const rows=items.map(item=>item&&typeof item==='object'&&!Array.isArray(item)?item:{value:item});
  const keys=[...new Set(rows.flatMap(Object.keys))];
  return [keys.map(csvCell).join(','),...rows.map(item=>keys.map(k=>csvCell(item[k])).join(','))].join(String.fromCharCode(13,10));
}
export async function deleteResults(taskId) { await rm(join(root,key(taskId)),{force:true,recursive:true}); }
