import {normalizeRules,buildArtifacts,requestPattern} from './core.js';
let queue=Promise.resolve();
async function userScriptsAPI(required){
 try{if(!chrome.userScripts)throw Error();await chrome.userScripts.getScripts();return chrome.userScripts;}catch{if(required)throw Error('正则规则需要启用用户脚本：请到 chrome://extensions → 本扩展详情 → 开启“允许用户脚本”（Chrome 138+）；旧版需开启开发者模式。开启后重新保存。');return null;}
}
async function install(rules){
 const regex=rules.some(r=>r.type==='regex');
 const api=await userScriptsAPI(regex);
 if(regex){for(const r of rules){const result=await chrome.declarativeNetRequest.isRegexSupported({regex:requestPattern(r),isCaseSensitive:false});if(!result.isSupported)throw Error('Chrome 网络规则不支持该表达式：'+r.domain+'（'+result.reason+'）。请避免反向引用、前后查找或过于复杂的表达式。');}}
 const engine=regex?await (await fetch(chrome.runtime.getURL('engine.js'))).text():'';
 const {scripts,network,mode}=buildArtifacts(rules,engine);
 const previousScripts=await chrome.scripting.getRegisteredContentScripts();
 const previousUserScripts=api?await api.getScripts():[];
 const previousRules=await chrome.declarativeNetRequest.getDynamicRules();
 try{
 await chrome.scripting.unregisterContentScripts();
 if(api)await api.unregister();
 if(scripts.length){if(mode==='regex')await api.register(scripts);else await chrome.scripting.registerContentScripts(scripts);}
 await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:previousRules.map(r=>r.id),addRules:network});
 }catch(error){
 await chrome.scripting.unregisterContentScripts();
 if(api)await api.unregister();
 if(previousScripts.length)await chrome.scripting.registerContentScripts(previousScripts);
 if(previousUserScripts.length)await api.register(previousUserScripts);
 await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:(await chrome.declarativeNetRequest.getDynamicRules()).map(r=>r.id),addRules:previousRules});
 throw error;
 }
}
function serial(fn){const next=queue.then(fn);queue=next.catch(()=>{});return next;}
async function restore(){try{const {rules=[]}=await chrome.storage.local.get('rules');await install(normalizeRules(rules));await chrome.storage.local.remove('applyError');await chrome.action.setBadgeText({text:''});}catch(e){await chrome.storage.local.set({applyError:e.message});await chrome.action.setBadgeText({text:'!'});console.error(e);}}
chrome.runtime.onInstalled.addListener(()=>serial(restore));
chrome.runtime.onStartup.addListener(()=>serial(restore));
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||message.type!=='saveRules')return;
 serial(async()=>{const rules=normalizeRules(message.rules);const {rules:old=[]}=await chrome.storage.local.get('rules');await install(rules);try{await chrome.storage.local.set({rules});await chrome.storage.local.remove('applyError');await chrome.action.setBadgeText({text:''});}catch(e){await install(old);throw e;}return rules;}).then(rules=>reply({ok:true,rules}),e=>reply({ok:false,error:e.message}));return true;
});
