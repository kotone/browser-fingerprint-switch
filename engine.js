(()=>{
 const key=Symbol.for('regional-fingerprint.apply.v1');
 if(globalThis[key])return;
 Object.defineProperty(globalThis,key,{value:(profile)=>{
 const define=(target,name,value)=>{try{Object.defineProperty(target,name,{configurable:true,get:()=>value});}catch{}};
 define(Navigator.prototype,'language',profile.languages[0]);
 define(Navigator.prototype,'languages',Object.freeze([...profile.languages]));
 const NativeDTF=Intl.DateTimeFormat;
 const effectiveOptions=options=>{const o=options==null?{}:{...options};if(o.timeZone===undefined)o.timeZone=profile.timeZone;return o;};
 const DTF=new Proxy(NativeDTF,{apply(target,thisArg,args){return Reflect.apply(target,thisArg,[args[0]===undefined?profile.languages:args[0],effectiveOptions(args[1])]);},construct(target,args,newTarget){return Reflect.construct(target,[args[0]===undefined?profile.languages:args[0],effectiveOptions(args[1])],newTarget);}});
 Intl.DateTimeFormat=DTF;
 const nativeTime=Date.prototype.getTime;
 const nativeUTC={};for(const part of ['FullYear','Month','Date','Day','Hours','Minutes','Seconds','Milliseconds'])nativeUTC[part]=Date.prototype['getUTC'+part];
 const partsFormatter=new NativeDTF('en-US',{timeZone:profile.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const offset=date=>{const t=nativeTime.call(date);if(!Number.isFinite(t))return NaN;const p=Object.fromEntries(partsFormatter.formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));return (Math.floor(t/1000)*1000-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second))/60000;};
 Object.defineProperty(Date.prototype,'getTimezoneOffset',{configurable:true,writable:true,value:function(){return offset(this);}});
 for(const part of Object.keys(nativeUTC)){Object.defineProperty(Date.prototype,'get'+part,{configurable:true,writable:true,value:function(){return nativeUTC[part].call(new Date(nativeTime.call(this)-offset(this)*60000));}});}
 for(const [method,defaults] of Object.entries({toLocaleString:{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'},toLocaleDateString:{year:'numeric',month:'numeric',day:'numeric'},toLocaleTimeString:{hour:'numeric',minute:'numeric',second:'numeric'}})){
 const native=Date.prototype[method];Object.defineProperty(Date.prototype,method,{configurable:true,writable:true,value:function(locales,options){if(!Number.isFinite(nativeTime.call(this)))return 'Invalid Date';const o=effectiveOptions(options);const dateKeys=['weekday','year','month','day','dayPeriod','hour','minute','second','fractionalSecondDigits','dateStyle','timeStyle'];if(!dateKeys.some(k=>o[k]!==undefined))Object.assign(o,defaults);return native.call(this,locales===undefined?profile.languages:locales,o);}});
 }
 }});
})();
