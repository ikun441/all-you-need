import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {catbusHome} from '../catbus-adapter.mjs';

// Catbus 0.3 has no credential-export command. This compatibility reader is
// deliberately read-only and scoped to the explicitly verified account alias.
export async function readCatbusSession(platform,alias,expectedUserId,{home=catbusHome}={}) {
  if(!['xhs','weibo','kuaishou','bilibili','xianyu'].includes(platform)||! /^[a-z0-9][a-z0-9_-]{0,31}$/.test(alias||'')||alias==='guest'||!expectedUserId)throw Object.assign(new Error('补充驱动账号参数无效'),{code:'INVALID_PROVIDER_ACCOUNT'});
  let saved;try{saved=JSON.parse(await readFile(join(home,'auth',platform,'web',alias+'.json'),'utf8'));}catch{throw Object.assign(new Error('无法读取 Catbus 指定账号会话，请重新认证'),{code:'CATBUS_SESSION_UNAVAILABLE'});}
  if(saved.schema!==1||saved.platform!==platform||saved.endpoint!=='web'||saved.account!==alias||String(saved.user?.id)!==String(expectedUserId))throw Object.assign(new Error('Catbus 会话与所选账号身份不一致'),{code:'PROVIDER_IDENTITY_MISMATCH'});
  const domains={weibo:['weibo.com','weibo.cn'],xhs:['xiaohongshu.com'],kuaishou:['kuaishou.com'],bilibili:['bilibili.com'],xianyu:['goofish.com','taobao.com','xianyu.com']}[platform];
  const cookies=(saved.scopes?.main?.cookies||[]).filter(c=>typeof c.name==='string'&&typeof c.value==='string'&&domains.some(domain=>String(c.domain||'').replace(/^\./,'')===domain||String(c.domain||'').endsWith('.'+domain)));
  const required={weibo:['SUB'],xhs:['web_session'],kuaishou:['userId'],bilibili:['SESSDATA','bili_jct'],xianyu:['_m_h5_tk']}[platform];
  if(!required.every(name=>cookies.some(c=>c.name===name&&c.value)))throw Object.assign(new Error('Catbus 主站会话字段缺失，请使用网页版 Cookie 重新认证'),{code:'PROVIDER_SESSION_INCOMPLETE'});
  return {cookies,userId:String(saved.user.id)};
}
