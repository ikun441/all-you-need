import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {probeCapabilities,listAccounts} from '../server/service.mjs';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const result=await probeCapabilities();const {accounts}=await listAccounts();
result.readyAccounts=Object.fromEntries([...new Set(result.rows.map(v=>v.platform))].map(p=>[p,accounts.filter(a=>a.platform===p&&a.ready).length]));
await mkdir(resolve(root,'docs'),{recursive:true});
await writeFile(resolve(root,'docs','CAPABILITY-REPORT.json'),JSON.stringify(result,null,2)+'\n');
const liveLabel={passed:'实测成功',partial:'实测部分完成',failed:'实测失败',not_tested:'未实测'};
const lines=['# 本机五类任务契约报告','', '生成时间：'+result.at,'',result.note,'','| 平台 | 类型 | 提供方 | 运行时/命令可用 | 参数映射 | 条件回退 | 真实验证 | 实测提供方 | 说明 |','| --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
for(const row of result.rows){const fallback=row.fallback;const fallbackLabel=fallback?(fallback.available?fallback.provider+'（可用）':fallback.provider+'（未安装）'):'—';lines.push('| '+[row.platform,row.kind,row.provider,row.registered?'是':'否',row.contractMapped?'通过':'未通过',fallbackLabel,liveLabel[row.liveStatus]||'未实测',row.lastExecutionProvider||'—',row.reason||row.command||fallback?.condition||''].map(v=>String(v).replaceAll('|','/')).join(' | ')+' |');}
lines.push('','账号 ready 数：'+JSON.stringify(result.readyAccounts),'','真实账号数据和凭证不写入此报告。目录检测不会向平台采集或发送。');
await writeFile(resolve(root,'docs','CAPABILITY-REPORT.md'),lines.join('\n')+'\n');
console.log(JSON.stringify({units:result.rows.length,mapped:result.rows.filter(v=>v.contractMapped).length,liveVerified:result.rows.filter(v=>v.liveVerified).length,readyAccounts:result.readyAccounts,report:'docs/CAPABILITY-REPORT.md'},null,2));
