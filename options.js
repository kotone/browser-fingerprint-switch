import {PROFILES,normalizeRules,matchProfile} from './core.js';
const rows=document.querySelector('#rows'),status=document.querySelector('#status');
function add(row={domain:'',profile:'default',type:'domain'}){
 const wrap=document.createElement('div');wrap.className='row';
 const type=document.createElement('select');type.className='type';type.setAttribute('aria-label','规则类型');type.add(new Option('域名','domain'));type.add(new Option('主机名正则','regex'));type.value=row.type||'domain';
 const input=document.createElement('input');input.placeholder='example.com 或主机名正则';input.value=row.domain;input.setAttribute('aria-label','匹配表达式');
 const select=document.createElement('select');select.className='profile';select.setAttribute('aria-label','指纹配置');for(const [value,p] of Object.entries(PROFILES))select.add(new Option(p.name,value));select.value=row.profile;
 const up=document.createElement('button');up.textContent='↑';up.title='上移（正则优先级）';up.onclick=()=>{if(wrap.previousElementSibling)rows.insertBefore(wrap,wrap.previousElementSibling);};
 const down=document.createElement('button');down.textContent='↓';down.title='下移（正则优先级）';down.onclick=()=>{if(wrap.nextElementSibling)rows.insertBefore(wrap.nextElementSibling,wrap);};
 const remove=document.createElement('button');remove.textContent='删除';remove.onclick=()=>wrap.remove();wrap.append(type,input,select,up,down,remove);rows.append(wrap);
}
function collect(){return normalizeRules([...rows.children].map(row=>({domain:row.querySelector('input').value,type:row.querySelector('.type').value,profile:row.querySelector('.profile').value})).filter(r=>r.domain.trim()));}
const {rules=[],applyError}=await chrome.storage.local.get(['rules','applyError']);rules.forEach(add);if(!rules.length)add();if(applyError){status.textContent=applyError;status.className='error';}
document.querySelector('#add').onclick=()=>add();
document.querySelector('#google').onclick=()=>add({type:'regex',domain:'^(?:[a-z0-9-]+\\.)*google\\.(?:com|co\\.jp|co\\.uk|com\\.au|de|fr|ca)$',profile:'us'});
document.querySelector('#test').onclick=()=>{try{const input=document.querySelector('#testHost').value.trim();const host=new URL(input.includes('://')?input:'https://'+input).hostname;document.querySelector('#testResult').textContent=host+' → '+PROFILES[matchProfile(host,collect())].name+'（当前编辑内容，保存后才应用）';}catch(e){document.querySelector('#testResult').textContent=e.message;}};
document.querySelector('#save').onclick=async()=>{const button=document.querySelector('#save');button.disabled=true;try{const result=await chrome.runtime.sendMessage({type:'saveRules',rules:collect()});if(!result?.ok)throw Error(result?.error||'保存失败');status.textContent='已保存并应用。请重新加载已打开的目标网页。';status.className='success';}catch(e){status.textContent=e.message;status.className='error';}finally{button.disabled=false;}};
