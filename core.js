export const PROFILES = {default:{name:'当前环境（不修改）'},us:{name:'美国 · 纽约',languages:['en-US','en'],timeZone:'America/New_York',acceptLanguage:'en-US,en;q=0.9'},jp:{name:'日本 · 东京',languages:['ja-JP','ja'],timeZone:'Asia/Tokyo',acceptLanguage:'ja-JP,ja;q=0.9'}};

// Regular expressions match the full hostname, not the path or protocol.
export function regexSource(value){
 let source=value.trim();
 if(source.startsWith('^'))source=source.slice(1);
 if(source.endsWith('$')&&!source.endsWith('\\$'))source=source.slice(0,-1);
 return source;
}
export function hostPattern(row){return row.type==='regex'?regexSource(row.domain):'(?:[a-z0-9-]+\\.)*'+row.domain.replaceAll('.','\\.');}
export function requestPattern(row){return '^https?://(?:'+hostPattern(row)+')(?::[0-9]+)?/';}
export function normalizeRules(input){
 if(!Array.isArray(input)||input.length>200)throw Error('最多支持 200 条规则');
 const seen=new Set();
 return input.map((row,index)=>{
 const type=row.type===undefined?'domain':row.type;
 if(!['domain','regex'].includes(type))throw Error('未知规则类型');
 let domain=String(row.domain||'').trim();
 if(!Object.hasOwn(PROFILES,row.profile))throw Error('未知配置');
 if(type==='regex'){
 if(!domain||domain.length>1000||/[^\x20-\x7e]/.test(domain)||domain.includes('/'))throw Error('正则请填写 ASCII 主机名表达式，不含 / 分隔符，长度不超过 1000');
 try{new RegExp('^(?:'+regexSource(domain)+')$','i');}catch{throw Error('正则表达式无效：'+domain);}
 }else{
 domain=domain.toLowerCase();
 if(domain.includes('://')){const u=new URL(domain);if(!['http:','https:'].includes(u.protocol))throw Error('仅支持 HTTP/HTTPS');domain=u.hostname;}
 domain=domain.replace(/^\*\./,'').replace(/\.$/,'');
 if(!domain||/[/:?#\s]/.test(domain))throw Error('请输入纯域名或 HTTP/HTTPS 网址');
 domain=new URL('https://'+domain).hostname;
 if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(domain))throw Error('域名格式不正确');
 }
 const key=type+':'+domain;if(seen.has(key))throw Error('规则重复：'+domain);seen.add(key);
 return {type,domain,profile:row.profile,index};
 }).sort((a,b)=>a.type!==b.type?(a.type==='domain'?-1:1):a.type==='domain'?b.domain.length-a.domain.length:a.index-b.index).map(({index,...row})=>row);
}
export function matchProfile(host,rules){
 host=host.toLowerCase().replace(/\.$/,'');
 return rules.find(r=>r.type==='regex'?new RegExp('^(?:'+regexSource(r.domain)+')$','i').test(host):host===r.domain||host.endsWith('.'+r.domain))?.profile||'default';
}
export function buildArtifacts(rules,engine=''){
 if(!rules.some(r=>r.type==='regex'))return {...buildDomainArtifacts(rules),mode:'domain'};
 const code='(()=>{const rules='+JSON.stringify(rules)+';const regexSource='+regexSource.toString()+';const matchProfile='+matchProfile.toString()+';const id=matchProfile(location.hostname,rules);if(id==="default")return;'+engine+';globalThis[Symbol.for("regional-fingerprint.apply.v1")]('+JSON.stringify(PROFILES)+'[id]);})();';
 return {mode:'regex',scripts:[{id:'fp-regex',matches:['http://*/*','https://*/*'],js:[{code}],runAt:'document_start',world:'MAIN',allFrames:true}],network:rules.map((r,i)=>({id:i+1,priority:rules.length-i,action:r.profile==='default'?{type:'allow'}:{type:'modifyHeaders',requestHeaders:[{header:'accept-language',operation:'set',value:PROFILES[r.profile].acceptLanguage}]},condition:{regexFilter:requestPattern(r),isUrlFilterCaseSensitive:false}}))};
}
function buildDomainArtifacts(rules){
 const scripts=[],network=[];let id=1;
 for(const row of rules){
 if(row.profile==='default')continue;
 const children=rules.filter(r=>r.domain.endsWith('.'+row.domain)).map(r=>r.domain);
 const patterns=d=>['*://'+d+'/*','*://*.'+d+'/*'];
 scripts.push({id:'fp-'+id,matches:patterns(row.domain),excludeMatches:children.flatMap(patterns),js:['engine.js',row.profile+'.js'],runAt:'document_start',world:'MAIN',allFrames:true,persistAcrossSessions:true});
 const headers=[{header:'accept-language',operation:'set',value:PROFILES[row.profile].acceptLanguage}];
 network.push({id:id++,priority:row.domain.length,action:{type:'modifyHeaders',requestHeaders:headers},condition:{requestDomains:[row.domain],...(children.length?{excludedRequestDomains:children}:{}),resourceTypes:['main_frame','sub_frame']}});
 network.push({id:id++,priority:row.domain.length,action:{type:'modifyHeaders',requestHeaders:headers},condition:{initiatorDomains:[row.domain],...(children.length?{excludedInitiatorDomains:children}:{}),excludedResourceTypes:['main_frame','sub_frame']}});
 }return {scripts,network};
}
