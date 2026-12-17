import {catbusAction} from '../catbus-adapter.mjs';
import {atpRuntimeStatus} from './supplements.mjs';
import {planAtpTask,executeAtpTask} from './atp-actions.mjs';
import {xhsRuntimeStatus,planXhsTask,executeXhsTask} from './xhs-actions.mjs';
export function supplementaryCapability(platform,kind){
  const supported=(['weibo','kuaishou','xiaohongshu'].includes(platform)&&['comment','reply'].includes(kind))||(platform==='bilibili'&&kind==='message')||(platform==='xianyu'&&kind==='collect');
  if(!supported)return null;
  const xhs=platform==='xiaohongshu',runtime=xhs?xhsRuntimeStatus():atpRuntimeStatus();
  const command=xhs?'feeds '+(kind==='reply'?'comment/reply':'comment'):platform+' '+(kind==='message'?'send':kind==='collect'?'search':'comment');
  const atpCommand=kind==='reply'?'comment':kind==='comment'?'comment':kind==='collect'?'search':'send';
  const featureAvailable=xhs?runtime.available:runtime.available&&(runtime.supports?.[platform]||[]).includes(atpCommand);
  const note=xhs
    ?(runtime.available?'小红书评论 sidecar 已安装；真实账号调用尚未验证':runtime.error)
    :(featureAvailable?'ATP 对应平台子命令已安装；真实账号调用尚未验证':runtime.available?'当前 ATP 构建未包含 '+platform+' '+atpCommand+' 子命令':'ATP 未安装；运行 npm run setup:atp');
  return{available:featureAvailable,state:featureAvailable?'supported':'unsupported',provider:xhs?'xiaohongshu-mcp':'atp',command,liveVerified:false,verification:'source_contract',note};
}
export function planSupplementary(task,provider){return provider==='atp'?planAtpTask(task):planXhsTask(task);}
export async function executePlatformTask(task,plan,account){
  const context={accountAlias:account.qrAlias,expectedUserId:account.userId};
  if(plan.provider==='atp')return executeAtpTask(task,context);
  if(plan.provider==='xiaohongshu-mcp')return executeXhsTask(task,context);
  const response=await catbusAction(task.platform,plan.resource,plan.action,plan.args,{account:account.qrAlias,timeout:task.kind==='collect'?300_000:180_000});
  return{provider:'catbus',data:response?.data??response?.result?.data??null,page:response?.page??null};
}
