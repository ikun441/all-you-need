import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTask, planTask, parseInterval } from './task-contract.mjs';
const base={platform:'douyin',accountId:'acct'};
const make=(kind,payload,platform='douyin')=>normalizeTask({...base,platform,kind,payload},['douyin','bilibili','xianyu']);
test('五类任务生成统一命令，回复保留根评论 ID',()=>{
  const cases=[['collect',{searchTerm:'猫',searchTime:'week',targetCount:42},' --time <all|day|week|half_year>\n --limit <n>', ['猫','--limit','42','--time','week']],['publish',{text:'正文',images:['photo.jpg']},' --text <值>\n --image <值>',['--text','正文','--image','photo.jpg']],['comment',{target:'post',text:'好看'},'',['post','好看']],['reply',{target:'post',text:'谢谢',commentId:'child',rootCommentId:'root'},' --reply-to <值>\n --root <值>',['post','谢谢','--reply-to','child','--root','root']],['message',{recipientId:'user',text:'你好'},' --to <值>',['你好','--to','user']]];
  for(const [kind,payload,help,expected] of cases) assert.deepEqual(planTask(make(kind,payload),help).args,expected);
});
test('拒绝未支持的搜索时间和发布参数；不把帮助文本提及的参数当选项',()=>{
  assert.throws(()=>planTask(make('collect',{searchTerm:'猫',searchTime:'week',targetCount:10}),' --limit <n>'),{code:'TIME_RANGE_UNAVAILABLE'});
  assert.throws(()=>planTask(make('publish',{text:'a',images:['x']}),' --text <值>  不支持 --image'),{code:'FIELD_UNAVAILABLE'});
});
test('闲鱼商品是联系收件人的上下文，不是独立的收件人',()=>{
  const valid=make('message',{recipientId:'seller',itemId:'product',text:'咨询'},'xianyu');
  assert.deepEqual(planTask(valid,' --to <值>\n --item <值>').args,['咨询','--to','seller','--item','product']);
  for(const p of [{itemId:'product',text:'a'},{recipientId:'a',conversationId:'b',text:'a'}]) assert.throws(()=>make('message',p));
});
test('校验总条数、对象类型、数组类型和未知字段',()=>{
  for(const payload of [null,[],{searchTerm:'a',searchTime:'all',targetCount:1.5},{searchTerm:'a',searchTime:'any',targetCount:1},{searchTerm:'a',searchTime:'all',targetCount:1,token:'bad'}]) assert.throws(()=>make('collect',payload));
  assert.throws(()=>make('publish',{images:'a.jpg'})); assert.throws(()=>make('publish',{video:'a.mp4',images:['a.jpg']})); assert.throws(()=>make('publish',{text:'@/etc/passwd'}));
});
test('执行间隔明确为秒或 s/m/h，拒绝零、负数和布尔值',()=>{
  assert.equal(parseInterval('1.5m'),90000); assert.equal(parseInterval('300'),300000); assert.equal(parseInterval(''),null);
  for(const value of ['0',-1,true,'tomorrow','9999999h']) assert.throws(()=>parseInterval(value),{code:'INVALID_INTERVAL'});
});
