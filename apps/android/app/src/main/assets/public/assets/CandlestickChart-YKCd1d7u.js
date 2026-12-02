import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{J as t}from"./index-YZ2WznkP.js";import{Yn as n}from"./icons-vendor-BjOcKANU.js";import{t as r}from"./react-vendor-D1wQsliT.js";import{i,n as a,r as o,t as s}from"./charts-vendor-DHC2Kdpv.js";var c={basisType:`ALMA`,basisLen:3,useRes:!0,intRes:4,offsetSigma:5,offsetALMA:.85,delayOffset:0,tradeType:`BOTH`,useAtr1:!1,useAtr2:!1,useVol:!1,useEmaRsi:!1,useEma200:!0,useAdx:!0,adxVariant:`ORIGINAL`,adxThreshold:18,useRsiCustom:!1,useBb:!1,useDemaAtr:!0,haCandles:!0,periodDema:7,periodAtr:14,factorAtr:1.5,tp1Pct:1.4,tp2Pct:2.8,tp3Pct:4.5,useTrail:!0,trailPct:1.2,trailAfterTp1:!0,beAfterTp1:!0,mainRibbonLen:180};function l(e){if(!e)return{...c};let t=e;return Number(t.intRes)===18&&Number(t.basisLen)===2&&t.useEma200===!1&&t.useAdx===!1&&Number(t.adxThreshold)===25&&Number(t.factorAtr)===1.7&&Number(t.tp1Pct)===1.5&&Number(t.trailPct)===2?{...c}:{...c,...e,basisLen:Math.max(1,Number(t.basisLen??c.basisLen)),intRes:Math.max(1,Number(t.intRes??c.intRes)),offsetSigma:Math.max(1,Number(t.offsetSigma??c.offsetSigma)),offsetALMA:Number(t.offsetALMA??c.offsetALMA),delayOffset:Math.max(0,Number(t.delayOffset??c.delayOffset)),tp1Pct:Number(t.tp1Pct??c.tp1Pct),tp2Pct:Number(t.tp2Pct??c.tp2Pct),tp3Pct:Number(t.tp3Pct??c.tp3Pct),trailPct:Number(t.trailPct??c.trailPct),mainRibbonLen:Math.max(21,Number(t.mainRibbonLen??c.mainRibbonLen))}}function u(e,t){let n=Math.max(1,Math.round(t)),r=Array(e.length).fill(NaN),i=n*(n+1)/2;for(let t=n-1;t<e.length;t++){let a=0;for(let r=0;r<n;r++)a+=(e[t-n+1+r]??0)*(r+1);r[t]=a/i}return r}function d(e,t){let n=O(e,t),r=O(n.map((t,n)=>Number.isFinite(t)?t:e[n]??0),t);return n.map((e,t)=>Number.isFinite(e)&&Number.isFinite(r[t])?2*e-r[t]:NaN)}function f(e,t){let n=O(e,t),r=n.map((t,n)=>Number.isFinite(t)?t:e[n]??0),i=O(r,t),a=O(i.map((e,t)=>Number.isFinite(e)?e:r[t]??0),t);return n.map((e,t)=>Number.isFinite(e)&&Number.isFinite(i[t])&&Number.isFinite(a[t])?3*(e-i[t])+a[t]:NaN)}function p(e,t,n){let r=Math.max(1,Math.round(n)),i=D(e.map((e,n)=>e*(t[n]??1)),r),a=D(t,r);return i.map((e,t)=>Number.isFinite(e)&&(a[t]??0)>0?e/a[t]:NaN)}function m(e,t){let n=Math.max(1,Math.round(t)),r=Array(e.length).fill(NaN),i=D(e,n);for(let t=0;t<e.length;t++)t<n-1||(t===n-1||!Number.isFinite(r[t-1])?r[t]=i[t]??e[t]??0:r[t]=(r[t-1]*(n-1)+(e[t]??0))/n);return r}function h(e,t){let n=Math.max(2,Math.round(t)),r=u(e,Math.max(1,Math.round(n/2))),i=u(e,n);return u(e.map((t,n)=>Number.isFinite(r[n])&&Number.isFinite(i[n])?2*r[n]-i[n]:e[n]??0),Math.max(1,Math.round(Math.sqrt(n))))}function g(e,t,n=0){let r=Math.max(2,Math.round(t)),i=Array(e.length).fill(NaN);for(let t=r-1;t<e.length;t++){let a=0,o=0,s=0,c=0;for(let n=0;n<r;n++){let i=e[t-r+1+n]??0;a+=n,o+=i,s+=n*i,c+=n*n}let l=r*c-a*a,u=l===0?0:(r*s-a*o)/l,d=(o-u*a)/r;i[t]=d+u*(r-1-n)}return i}function _(e,t,n=.85,r=6){let i=Math.max(1,Math.round(t)),a=Array(e.length).fill(NaN);if(i===1)return[...e];let o=Math.max(.1,r),s=n*(i-1),c=i/o,l=Array(i),u=0;for(let e=0;e<i;e++){let t=Math.exp(-((e-s)*(e-s))/(2*c*c));l[e]=t,u+=t}for(let t=i-1;t<e.length;t++){let n=0;for(let r=0;r<i;r++)n+=(e[t-i+1+r]??0)*l[r];a[t]=u>0?n/u:e[t]}return a}function v(e,t){let n=Math.max(2,Math.round(t)),r=Array(e.length).fill(0),i=Math.exp(-1.414*Math.PI/n),a=2*i*Math.cos(1.414*Math.PI/n),o=-i*i,s=1-a-o;for(let t=0;t<e.length;t++){let n=e[t]??0,i=e[Math.max(0,t-1)]??n,c=r[Math.max(0,t-1)]??n,l=r[Math.max(0,t-2)]??n;r[t]=t<2?n:s*((n+i)/2)+a*c+o*l}return r}function y(e,t,n,r=5,i=.85,a){switch(e){case`EMA`:return O(t,n);case`DEMA`:return d(t,n);case`TEMA`:return f(t,n);case`WMA`:return u(t,n);case`VWMA`:return p(t,a??t.map(()=>1),n);case`SMMA`:return m(t,n);case`HullMA`:return h(t,n);case`LSMA`:return g(t,n,r);case`ALMA`:return _(t,n,i,r);case`TMA`:return D(D(t,n).map((e,n)=>Number.isFinite(e)?e:t[n]??0),n);case`SSMA`:return v(t,n);default:return D(t,n)}}function b(e){let t=[];for(let n=0;n<e.length;n++){let r=e[n],i=(r.open+r.high+r.low+r.close)/4,a=n===0?(r.open+r.close)/2:(t[n-1].open+t[n-1].close)/2,o=Math.max(r.high,a,i),s=Math.min(r.low,a,i);t.push({timestamp:r.timestamp,open:a,high:o,low:s,close:i,volume:r.volume})}return t}function x(e,t={}){if(!e.length)return[];let n=(t.haCandles===!1?e:b(e)).map(e=>e.close),r=d(n,t.periodDema??7),i=I(e,t.periodAtr??14),a=t.factorAtr??1.5,o=[],s=Number.isFinite(r[0])?r[0]:n[0],c=Number.isFinite(i[0])?i[0]:s*.006,l=s+c*a,u=s-c*a,f=s,p=`BULL`;for(let t=0;t<e.length;t++){let s=Number.isFinite(r[t])?r[t]:n[t],c=(Number.isFinite(i[t])?i[t]:s*.006)*a,d=s+c,m=s-c,h=t===0||d<l||f>l?d:l,g=t===0||m>u||f<u?m:u;t>0&&(p===`BEAR`&&s>l?p=`BULL`:p===`BULL`&&s<u&&(p=`BEAR`));let _=p===`BULL`?g:h;l=h,u=g,f=s,o.push({time:Math.floor(e[t].timestamp/1e3),value:_,trend:p})}return o}function S(e,t={}){if(e.length<15)return{bands:[],series:[],bullCross:!1,bearCross:!1};let n=Math.max(21,Math.min(t.mainLen??180,Math.floor(e.length*.85))),r=t.offsetAlma??.85,i=t.sigmaAlma??6,a=e.map(e=>e.close),o=[n];for(let e=1;e<8;e++)o.push(Math.max(3,Math.round(o[e-1]/1.61803398875)));let s=o.map(e=>_(a,e,r,i)),c=[`#22c55e`,`#10b981`,`#14b8a6`,`#06b6d4`,`#3b82f6`,`#6366f1`,`#a855f7`,`#ec4899`],l=s.map((t,n)=>({label:`ALMA #${n+1} (${o[n]})`,color:c[n]??`#3b82f6`,points:t.map((t,n)=>({time:Math.floor(e[n].timestamp/1e3),value:t})).filter(e=>Number.isFinite(e.value))})),u=s[7],d=s[6],f=e.length-1,p=Math.max(0,f-1);return{bands:l,series:s,bullCross:Number.isFinite(u[f])&&Number.isFinite(d[f])&&u[p]<=d[p]&&u[f]>d[f],bearCross:Number.isFinite(u[f])&&Number.isFinite(d[f])&&u[p]>=d[p]&&u[f]<d[f]}}function C(e,t,n,r){let i=e.length,a=Array(i).fill(20);if(i<t+5)return a;let o=0,s=0,c=0,l=Array(i).fill(0);for(let n=1;n<i;n++){let r=e[n],i=e[n-1],a=Math.max(r.high-r.low,Math.abs(r.high-i.close),Math.abs(r.low-i.close)),u=r.high-i.high>i.low-r.low?Math.max(r.high-i.high,0):0,d=i.low-r.low>r.high-i.high?Math.max(i.low-r.low,0):0;o=o-o/t+a,s=s-s/t+u,c=c-c/t+d;let f=o>0?s/o*100:0,p=o>0?c/o*100:0,m=f+p;l[n]=m>0?Math.abs(f-p)/m*100:0}return r===`MASANAKAMURA`?D(l,t).map(e=>Number.isFinite(e)?e:20):m(l,n).map(e=>Number.isFinite(e)?e:20)}function w(e){return{"1m":6e4,"3m":18e4,"5m":3e5,"15m":9e5,"30m":18e5,"1h":36e5,"2h":72e5,"4h":144e5,"1d":864e5,"1w":6048e5}[e]??9e5}function T(e,t=`15m`,n){let r=l(n);if(e.length<25)return{outputs:[],closeSeriesAlt:[],openSeriesAlt:[],demaAtr:[],almaRibbon:{bands:[],series:[],bullCross:!1,bearCross:!1},markers:[]};let i=w(t),a=r.delayOffset,o=e.map((t,n)=>e[Math.max(0,n-a)].close),s=e.map((t,n)=>e[Math.max(0,n-a)].open),c=e.map(e=>e.volume),u=y(r.basisType,o,r.basisLen,r.offsetSigma,r.offsetALMA,c),d=y(r.basisType,s,r.basisLen,r.offsetSigma,r.offsetALMA,c),f=[...u],p=[...d];if(r.useRes&&r.intRes>1){let t=Math.min(r.intRes,Math.max(2,Math.floor(e.length/Math.max(4,r.basisLen+2)))),n=[];for(let r=0;r+t-1<e.length;r+=t){let i=r+t-1,o=0;for(let t=r;t<=i;t++)o+=e[t].volume;n.push({closeTimeIdx:i,open:e[Math.max(0,r-a)].open,close:e[Math.max(0,i-a)].close,volume:o})}if(n.length>=r.basisLen+1){let t=n.map(e=>e.open),i=n.map(e=>e.close),a=n.map(e=>e.volume),o=y(r.basisType,i,r.basisLen,r.offsetSigma,r.offsetALMA,a),s=y(r.basisType,t,r.basisLen,r.offsetSigma,r.offsetALMA,a),c=-1;for(let t=0;t<e.length;t++){for(;c+1<n.length&&n[c+1].closeTimeIdx<=t;)c++;c>=0&&Number.isFinite(o[c])&&Number.isFinite(s[c])&&(f[t]=o[c],p[t]=s[c])}}}let m=e.map(e=>e.close),h=I(e,14),g=M(m,14),_=O(g.map(e=>Number.isFinite(e)?e:50),20),v=O(m,20),b=O(m,Math.min(200,Math.max(20,Math.floor(e.length*.7)))),T=D(c,14),E=R(m,20,2),k=C(e,14,14,r.adxVariant),A=x(e,{haCandles:r.haCandles,periodDema:r.periodDema,periodAtr:r.periodAtr,factorAtr:r.factorAtr}),j=S(e,{mainLen:r.mainRibbonLen,offsetAlma:r.offsetALMA,sigmaAlma:6}),N=m.map((e,t)=>t>0?Math.max(e-m[t-1],0):0),P=m.map((e,t)=>t>0?Math.max(m[t-1]-e,0):0),F=O(N,14),L=O(P,14),z=m.map((e,t)=>{let n=F[t]??1,r=L[t]??1;return!Number.isFinite(n)||!Number.isFinite(r)||r<=0?50:100-100/(1+n/r)}),B=O(z,30),V=[],H=[],U=[],W=[];for(let t=0;t<e.length;t++){let n=e[t],a=Math.floor(n.timestamp/1e3),o=f[t],s=p[t],c=t>0?f[t-1]:o,l=t>0?p[t-1]:s;Number.isFinite(o)&&Number.isFinite(s)&&(H.push({time:a,value:o}),U.push({time:a,value:s}));let u=Number.isFinite(h[t])?h[t]:n.close*.008,d=Number.isFinite(g[t])?g[t]:50,m=A[t],y=t>1&&Number.isFinite(o)&&Number.isFinite(s)&&Number.isFinite(c)&&Number.isFinite(l)&&c<=l&&o>s,x=t>1&&Number.isFinite(o)&&Number.isFinite(s)&&Number.isFinite(c)&&Number.isFinite(l)&&c>=l&&o<s,S=y&&(r.tradeType===`BOTH`||r.tradeType===`LONG`),C=x&&(r.tradeType===`BOTH`||r.tradeType===`SHORT`);if(r.useAtr1&&t>=20){let e=h.slice(t-19,t+1).filter(Number.isFinite),n=e.length?Math.max(...e):u,r=e.length?Math.min(...e):u,i=n>r?(u-r)/(n-r):.5;i<=.2&&(S=!1),i<=.5&&(C=!1)}if(r.useAtr2&&t>=2){let e=h[t-2];Number.isFinite(e)&&!(u>e)&&(S=!1,C=!1)}if(r.useVol&&Number.isFinite(T[t])&&(n.volume>T[t]*1.5||(S=!1,C=!1)),r.useEmaRsi){let e=v[t]??n.close,r=_[t]??50;n.close>e&&d>60&&d>r||(S=!1),n.close<e&&d<40&&d<r||(C=!1)}if(r.useEma200){let e=b[t],r=b[Math.max(0,t-4)];Number.isFinite(e)&&(n.close>e&&(!Number.isFinite(r)||e>=r*.9995)||(S=!1),n.close<e&&(!Number.isFinite(r)||e<=r*1.0005)||(C=!1))}if(r.useAdx&&t>=1&&k[t]<r.adxThreshold&&(S=!1,C=!1),r.useRsiCustom){let e=z[t]??50,n=B[t]??50;e>50||e>n||(S=!1),e<50||e<n||(C=!1)}r.useBb&&t>=1&&(Number.isFinite(E.upper[t])&&Number.isFinite(E.upper[t-1])&&!(E.upper[t]>E.upper[t-1])&&(S=!1),Number.isFinite(E.lower[t])&&Number.isFinite(E.lower[t-1])&&!(E.lower[t]<E.lower[t-1])&&(C=!1)),r.useDemaAtr&&m&&(m.trend!==`BULL`&&(S=!1),m.trend!==`BEAR`&&(C=!1));let w=j.series[7]?.[t],D=j.series[3]?.[t],O=v[t]??n.close;Number.isFinite(w)&&Number.isFinite(D)&&(S&&w<D*.9985&&(S=!1),C&&w>D*1.0015&&(C=!1)),S&&(d>68||n.close-O>u*1.6)&&(S=!1),C&&(d<32||O-n.close>u*1.6)&&(C=!1);let M=S?`LONG`:C?`SHORT`:`NONE`,N=Number.isFinite(o)&&Number.isFinite(s)?o>s?`BULLISH`:o<s?`BEARISH`:`NEUTRAL`:`NEUTRAL`,P=Math.max(u*1.8,n.close*.0055),F=Math.max(P*1.2,n.close*(r.tp1Pct/100)),I=Math.max(P*2.2,n.close*(r.tp2Pct/100)),L=Math.max(P*3.5,n.close*(r.tp3Pct/100)),R=M===`LONG`?n.close+F:M===`SHORT`?n.close-F:void 0,G=M===`LONG`?n.close+I:M===`SHORT`?n.close-I:void 0,K=M===`LONG`?n.close+L:M===`SHORT`?n.close-L:void 0,q=M===`LONG`?n.close-P:M===`SHORT`?n.close+P:void 0;M===`LONG`?W.push({time:a,position:`belowBar`,color:`#27cd86`,shape:`arrowUp`,text:`خرید / BUY`}):M===`SHORT`&&W.push({time:a,position:`aboveBar`,color:`#eb493d`,shape:`arrowDown`,text:`فروش / SELL`}),V.push({timestamp:n.timestamp,closeTime:n.timestamp+i,trend:N,signal:M,reason:M===`NONE`?`No crossover`:`KIYA BOT v11 (${r.basisType} HTF×${r.intRes}${r.useDemaAtr?` + DEMA ATR`:``})`,price:n.close,atr:u,rsi:d,stopLoss:q,tp1:R,tp2:G,tp3:K})}return{outputs:V,closeSeriesAlt:H,openSeriesAlt:U,demaAtr:A,almaRibbon:j,markers:W}}function E(e,t){let n=[`Sun`,`Mon`,`Tue`,`Wed`,`Thu`,`Fri`,`Sat`].map((e,t)=>({dayIndex:t,dayName:e,openedTotal:0,openedWins:0,openedLosses:0,openedWinRate:0,closedTotal:0,closedWins:0,closedLosses:0,closedWinRate:0})),r=new Map,i=t,a=new Map,o=new Map;for(let t of e){let e=t.pnlUsd>0,s=new Date(t.entryTime).getUTCDay(),c=new Date(t.exitTime).getUTCDay(),l=n[s];l.openedTotal++,e?l.openedWins++:l.openedLosses++;let u=n[c];u.closedTotal++,e?u.closedWins++:u.closedLosses++;let d=new Date(t.exitTime),f=d.getUTCFullYear(),p=d.getUTCMonth()+1,m=`${f}-${p}`;a.has(f)||a.set(f,Math.max(1,i)),o.has(m)||o.set(m,Math.max(1,i)),r.has(f)||r.set(f,new Map);let h=r.get(f);h.set(p,(h.get(p)??0)+t.pnlUsd),i+=t.pnlUsd}for(let e of n)e.openedWinRate=e.openedTotal>0?Number((e.openedWins/e.openedTotal*100).toFixed(1)):0,e.closedWinRate=e.closedTotal>0?Number((e.closedWins/e.closedTotal*100).toFixed(1)):0;let s=[];for(let[e,n]of[...r.entries()].sort((e,t)=>e[0]-t[0])){let r={},i=0;for(let a=1;a<=12;a++){let s=n.get(a)??0;i+=s;let c=o.get(`${e}-${a}`)??Math.max(1,t);r[a]=n.has(a)?Number((s/c*100).toFixed(2)):0}let c=a.get(e)??Math.max(1,t);s.push({year:e,months:r,yearPct:Number((i/c*100).toFixed(2))})}return{monthlyBreakdown:s,dayOfWeekStats:n}}function D(e,t){let n=Array(e.length).fill(NaN);if(t<=0)return n;let r=0;for(let i=0;i<e.length;i++)r+=e[i]??0,i>=t&&(r-=e[i-t]??0),i>=t-1&&(n[i]=r/t);return n}function O(e,t){let n=Array(e.length).fill(NaN);if(t<=0||e.length<t)return n;let r=2/(t+1),i=0;for(let n=0;n<t;n++)i+=e[n]??0;let a=i/t;n[t-1]=a;for(let i=t;i<e.length;i++)a=((e[i]??a)-a)*r+a,n[i]=a;return n}function k(e,t){let n=Array(e.length).fill(NaN);if(t<=0||e.length<t)return n;let r=1/t,i=0;for(let n=0;n<t;n++)i+=e[n]??0;let a=i/t;n[t-1]=a;for(let i=t;i<e.length;i++)a=r*(e[i]??a)+(1-r)*a,n[i]=a;return n}function A(e,t){let n=Array(e.length).fill(NaN);if(t<2||e.length<t)return n;let r=Math.max(1,Math.floor(t/2)),i=Math.max(1,Math.round(Math.sqrt(t))),a=u(e,r),o=u(e,t),s=e.map((e,t)=>Number.isFinite(a[t])&&Number.isFinite(o[t])?2*a[t]-o[t]:NaN),c=s.findIndex(e=>Number.isFinite(e));if(c<0)return n;let l=u(s.slice(c),i);for(let e=0;e<l.length;e++)n[c+e]=l[e];return n}function j(e){let t=Array(e.length).fill(NaN),n=0,r=0,i=-1;for(let a=0;a<e.length;a++){let o=e[a],s=Math.floor(o.timestamp/864e5);s!==i&&(i=s,n=0,r=0);let c=(o.high+o.low+o.close)/3,l=Math.max(1e-4,o.volume);n+=c*l,r+=l,t[a]=r>0?n/r:c}return t}function M(e,t=14){let n=Array(e.length).fill(NaN);if(e.length<=t)return n;let r=0,i=0;for(let n=1;n<=t;n++){let t=(e[n]??0)-(e[n-1]??0);t>=0?r+=t:i+=Math.abs(t)}r/=t,i/=t,n[t]=i===0?100:100-100/(1+r/i);for(let a=t+1;a<e.length;a++){let o=(e[a]??0)-(e[a-1]??0),s=o>0?o:0,c=o<0?Math.abs(o):0;r=(r*(t-1)+s)/t,i=(i*(t-1)+c)/t,n[a]=i===0?100:100-100/(1+r/i)}return n}function N(e,t=12,n=26,r=9){let i=O(e,t),a=O(e,n),o=e.map((e,t)=>Number.isFinite(i[t])&&Number.isFinite(a[t])?i[t]-a[t]:NaN),s=o.findIndex(e=>Number.isFinite(e)),c=Array(e.length).fill(NaN),l=Array(e.length).fill(NaN);if(s>=0){let e=O(o.slice(s),r);for(let t=0;t<e.length;t++){let n=s+t;c[n]=e[t],Number.isFinite(c[n])&&Number.isFinite(o[n])&&(l[n]=o[n]-c[n])}}return{line:o,signal:c,histogram:l}}function P(e,t=14,n=3,r=3){let i=Array(e.length).fill(NaN);for(let n=t-1;n<e.length;n++){let r=-1/0,a=1/0;for(let i=n-t+1;i<=n;i++)r=Math.max(r,e[i].high),a=Math.min(a,e[i].low);let o=r-a;i[n]=o>0?(e[n].close-a)/o*100:50}let a=i.findIndex(e=>Number.isFinite(e)),o=Array(e.length).fill(NaN),s=Array(e.length).fill(NaN);if(a>=0){let e=D(i.slice(a),n);for(let t=0;t<e.length;t++)o[a+t]=e[t];let t=o.findIndex(e=>Number.isFinite(e));if(t>=0){let e=D(o.slice(t),r);for(let n=0;n<e.length;n++)s[t+n]=e[n]}}return{k:o,d:s}}function F(e,t=14,n=14,r=3,i=3){let a=M(e,t),o=Array(e.length).fill(NaN);for(let t=n-1;t<e.length;t++){let e=-1/0,r=1/0,i=!0;for(let o=t-n+1;o<=t;o++){if(!Number.isFinite(a[o])){i=!1;break}e=Math.max(e,a[o]),r=Math.min(r,a[o])}if(i){let n=e-r;o[t]=n>0?(a[t]-r)/n*100:50}}let s=o.findIndex(e=>Number.isFinite(e)),c=Array(e.length).fill(NaN),l=Array(e.length).fill(NaN);if(s>=0){let e=D(o.slice(s),r);for(let t=0;t<e.length;t++)c[s+t]=e[t];let t=c.findIndex(e=>Number.isFinite(e));if(t>=0){let e=D(c.slice(t),i);for(let n=0;n<e.length;n++)l[t+n]=e[n]}}return{k:c,d:l}}function I(e,t=14){let n=Array(e.length).fill(NaN);if(e.length<=t)return n;let r=Array(e.length).fill(0);for(let t=0;t<e.length;t++){let n=e[t];if(t===0)r[t]=n.high-n.low;else{let i=e[t-1].close;r[t]=Math.max(n.high-n.low,Math.abs(n.high-i),Math.abs(n.low-i))}}let i=0;for(let e=1;e<=t;e++)i+=r[e]??0;let a=i/t;n[t]=a;for(let i=t+1;i<e.length;i++)a=(a*(t-1)+(r[i]??0))/t,n[i]=a;return n}function L(e,t=14,n=14){let r=e.length,i=Array(r).fill(NaN),a=Array(r).fill(NaN),o=Array(r).fill(NaN);if(r<=t*2)return{adx:o,plusDI:i,minusDI:a};let s=Array(r).fill(0),c=Array(r).fill(0),l=Array(r).fill(0);for(let t=1;t<r;t++){let n=e[t],r=e[t-1];s[t]=Math.max(n.high-n.low,Math.abs(n.high-r.close),Math.abs(n.low-r.close));let i=n.high-r.high,a=r.low-n.low;c[t]=i>a&&i>0?i:0,l[t]=a>i&&a>0?a:0}let u=k(s.slice(1),t),d=k(c.slice(1),t),f=k(l.slice(1),t),p=Array(r).fill(NaN);for(let e=1;e<r;e++){let t=u[e-1],n=d[e-1],r=f[e-1];if(Number.isFinite(t)&&t>0&&Number.isFinite(n)&&Number.isFinite(r)){let o=100*n/t,s=100*r/t;i[e]=o,a[e]=s;let c=o+s;p[e]=c>0?100*Math.abs(o-s)/c:0}}let m=p.findIndex(e=>Number.isFinite(e));if(m>=0){let e=k(p.slice(m),n);for(let t=0;t<e.length;t++)o[m+t]=e[t]}return{adx:o,plusDI:i,minusDI:a}}function R(e,t=20,n=2){let r=D(e,t),i=Array(e.length).fill(NaN),a=Array(e.length).fill(NaN);for(let o=t-1;o<e.length;o++){let s=r[o],c=0;for(let n=o-t+1;n<=o;n++){let t=(e[n]??s)-s;c+=t*t}let l=Math.sqrt(c/t);i[o]=s+n*l,a[o]=s-n*l}return{upper:i,mid:r,lower:a}}function z(e,t=20,n=1.5,r=10){let i=O(e.map(e=>e.close),t),a=I(e,r);return{upper:e.map((e,t)=>Number.isFinite(i[t])&&Number.isFinite(a[t])?i[t]+n*a[t]:NaN),mid:i,lower:e.map((e,t)=>Number.isFinite(i[t])&&Number.isFinite(a[t])?i[t]-n*a[t]:NaN)}}function B(e,t=20){let n=Array(e.length).fill(NaN),r=Array(e.length).fill(NaN),i=Array(e.length).fill(NaN);for(let a=t-1;a<e.length;a++){let o=-1/0,s=1/0;for(let n=a-t+1;n<=a;n++)o=Math.max(o,e[n].high),s=Math.min(s,e[n].low);n[a]=o,r[a]=s,i[a]=(o+s)/2}return{upper:n,mid:i,lower:r}}function V(e,t=3,n=10){let r=e.length,i=Array(r).fill(NaN),a=Array(r).fill(1),o=I(e,n),s=NaN,c=NaN,l=1;for(let n=0;n<r;n++){if(!Number.isFinite(o[n]))continue;let r=e[n],u=(r.high+r.low)/2,d=u+t*o[n],f=u-t*o[n];if(!Number.isFinite(s)||!Number.isFinite(c))s=d,c=f,l=r.close>=u?1:-1;else{let t=e[n-1].close;c=f>c||t<c?f:c,s=d<s||t>s?d:s,l===1&&r.close<c?l=-1:l===-1&&r.close>s&&(l=1)}a[n]=l,i[n]=l===1?c:s}return{line:i,direction:a}}function H(e,t=9,n=26,r=52){let i=(t,n)=>{if(t<n-1)return NaN;let r=-1/0,i=1/0;for(let a=t-n+1;a<=t;a++)r=Math.max(r,e[a].high),i=Math.min(i,e[a].low);return(r+i)/2},a=e.map((e,n)=>i(n,t)),o=e.map((e,t)=>i(t,n));return{tenkan:a,kijun:o,spanA:e.map((e,t)=>Number.isFinite(a[t])&&Number.isFinite(o[t])?(a[t]+o[t])/2:NaN),spanB:e.map((e,t)=>i(t,r))}}function U(e,t=20){let n=e.map(e=>(e.high+e.low+e.close)/3),r=D(n,t),i=Array(e.length).fill(NaN);for(let a=t-1;a<e.length;a++){let e=r[a],o=0;for(let r=a-t+1;r<=a;r++)o+=Math.abs(n[r]-e);let s=o/t;i[a]=s>0?(n[a]-e)/(.015*s):0}return i}function W(e,t=14){let n=Array(e.length).fill(NaN);if(e.length<=t)return n;let r=e.map(e=>(e.high+e.low+e.close)/3);for(let i=t;i<e.length;i++){let a=0,o=0;for(let n=i-t+1;n<=i;n++){let t=r[n]*Math.max(1e-4,e[n].volume);r[n]>r[n-1]?a+=t:r[n]<r[n-1]&&(o+=t)}o===0?n[i]=100:n[i]=100-100/(1+a/o)}return n}function G(e){let t=Array(e.length).fill(0);for(let n=1;n<e.length;n++){let r=e[n],i=e[n-1];r.close>i.close?t[n]=t[n-1]+r.volume:r.close<i.close?t[n]=t[n-1]-r.volume:t[n]=t[n-1]}return t}function K(e,t=.02,n=.2){let r=e.length,i=Array(r).fill(NaN);if(r<3)return i;let a=e[1].close>=e[0].close,o=t,s=a?e[1].high:e[1].low,c=a?e[0].low:e[0].high;i[1]=c;for(let l=2;l<r;l++){let r=e[l];c+=o*(s-c),a?(c=Math.min(c,e[l-1].low,e[l-2].low),r.low<c?(a=!1,c=s,s=r.low,o=t):r.high>s&&(s=r.high,o=Math.min(n,o+t))):(c=Math.max(c,e[l-1].high,e[l-2].high),r.high>c?(a=!0,c=s,s=r.high,o=t):r.low<s&&(s=r.low,o=Math.min(n,o+t))),i[l]=c}return i}function q(e,t=14){let n=Array(e.length).fill(NaN);for(let r=t-1;r<e.length;r++){let i=-1/0,a=1/0;for(let n=r-t+1;n<=r;n++)i=Math.max(i,e[n].high),a=Math.min(a,e[n].low);let o=i-a;n[r]=o>0?(i-e[r].close)/o*-100:-50}return n}function J(e,t=9){let n=Array(e.length).fill(NaN);for(let r=t;r<e.length;r++){let i=e[r-t]??0;n[r]=i===0?0:((e[r]??0)-i)/i*100}return n}function Y(e,t,n){let r=(e+t+n)/3,i=2*r-t,a=2*r-e,o=r+(e-t),s=r-(e-t);return{pp:r,r1:i,r2:o,r3:e+2*(r-t),s1:a,s2:s,s3:t-2*(e-r)}}function ee(e,t=3,n=2){let r=Array(e.length).fill(NaN),i=Array(e.length).fill(NaN),a=NaN,o=NaN;for(let s=t+n;s<e.length;s++){let c=s-n,l=e[c],u=!0,d=!0;for(let n=c-t;n<=s;n++)n!==c&&((e[n]?.high??-1/0)>=l.high&&(u=!1),(e[n]?.low??1/0)<=l.low&&(d=!1));u&&(a=l.high),d&&(o=l.low),r[s]=a,i[s]=o}return{confirmedHighs:r,confirmedLows:i}}var te=new Map;function ne(e){return te.get(e)}var re=[{id:`pine_smc_orderblocks_hud`,nameFa:`Pine v5: اسمارت مانی (SMC Order Blocks + FVG + Box/Label/Line/Table)`,nameEn:`Pine v5: SMC Order Blocks + FVG + Full TV Graphics`,descriptionFa:`نمونه کامل Pine Script v5 با رسم باکس‌های Order Block و FVG، خطوط BOS، لیبل‌ها و جدول HUD زنده روی چارت.`,descriptionEn:`Full TradingView Pine v5 showcase using box.new, line.new, label.new, table.new, pivot structure & fill clouds.`,language:`pine`,category:`Smart Money v5`,code:`//@version=5
strategy("SMC Order Blocks + FVG + TV HUD", overlay=true)

swingLen = input.int(5, title="Swing Pivot Length")
emaFast = ta.ema(close, 21)
emaSlow = ta.ema(close, 55)
rsiVal = ta.rsi(close, 14)
atrVal = ta.atr(14)

pFast = plot(emaFast, title="EMA 21", color=color.aqua, linewidth=2)
pSlow = plot(emaSlow, title="EMA 55", color=color.orange, linewidth=2)
fill(pFast, pSlow, color=emaFast >= emaSlow ? color.new(color.green, 84) : color.new(color.red, 84))

ph = ta.pivothigh(high, swingLen, swingLen)
pl = ta.pivotlow(low, swingLen, swingLen)

var float lastSwingHigh = na
var float lastSwingLow = na
var box bullOb = na
var box bearOb = na

if not na(ph)
    lastSwingHigh := ph
    label.new(bar_index - swingLen, ph, text="SH", style=label.style_label_down, color=color.new(color.red, 20), textcolor=color.white)

if not na(pl)
    lastSwingLow := pl
    label.new(bar_index - swingLen, pl, text="SL", style=label.style_label_up, color=color.new(color.green, 20), textcolor=color.white)

bullFvg = low > high[2] and (low - high[2]) > atrVal * 0.25
bearFvg = high < low[2] and (low[2] - high) > atrVal * 0.25

if bullFvg
    box.new(left=bar_index - 2, top=low, right=bar_index + 10, bottom=high[2], border_color=color.new(color.lime, 40), bgcolor=color.new(color.lime, 86), text="FVG+")

if bearFvg
    box.new(left=bar_index - 2, top=low[2], right=bar_index + 10, bottom=high, border_color=color.new(color.rose, 40), bgcolor=color.new(color.rose, 86), text="FVG-")

bosBull = not na(lastSwingHigh) and ta.crossover(close, lastSwingHigh)
bosBear = not na(lastSwingLow) and ta.crossunder(close, lastSwingLow)

if bosBull
    line.new(bar_index - 8, lastSwingHigh, bar_index + 2, lastSwingHigh, color=color.lime, style=line.style_dashed, width=2)
    label.new(bar_index, high + atrVal * 0.4, text="BOS ▲", style=label.style_label_down, color=color.lime, textcolor=color.black)
    bullOb := box.new(left=bar_index - 3, top=high[2], right=bar_index + 14, bottom=low[2], border_color=color.aqua, bgcolor=color.new(color.aqua, 84), text="Bull OB")

if bosBear
    line.new(bar_index - 8, lastSwingLow, bar_index + 2, lastSwingLow, color=color.red, style=line.style_dashed, width=2)
    label.new(bar_index, low - atrVal * 0.4, text="BOS ▼", style=label.style_label_up, color=color.red, textcolor=color.white)
    bearOb := box.new(left=bar_index - 3, top=high[2], right=bar_index + 14, bottom=low[2], border_color=color.orange, bgcolor=color.new(color.orange, 84), text="Bear OB")

var table hud = table.new(position.top_right, 2, 4, bgcolor=color.new(color.black, 20), border_color=color.new(color.aqua, 60))
if barstate.islast
    table.cell(hud, 0, 0, "Dollarino SMC v5", text_color=color.aqua, bgcolor=color.new(color.blue, 65))
    table.cell(hud, 1, 0, "LIVE", text_color=color.lime, bgcolor=color.new(color.green, 75))
    table.cell(hud, 0, 1, "Trend EMA", text_color=color.silver)
    table.cell(hud, 1, 1, emaFast >= emaSlow ? "BULLISH" : "BEARISH", text_color=emaFast >= emaSlow ? color.lime : color.red)
    table.cell(hud, 0, 2, "RSI (14)", text_color=color.silver)
    table.cell(hud, 1, 2, str.tostring(rsiVal, "#.##"), text_color=color.yellow)
    table.cell(hud, 0, 3, "ATR (14)", text_color=color.silver)
    table.cell(hud, 1, 3, str.tostring(atrVal, "#.##"), text_color=color.white)

longCond = bosBull or (ta.crossover(emaFast, emaSlow) and rsiVal > 45)
shortCond = bosBear or (ta.crossunder(emaFast, emaSlow) and rsiVal < 55)
strategy.entry("SMC Long", strategy.long, when=longCond)
strategy.entry("SMC Short", strategy.short, when=shortCond)
`},{id:`pine_ema_rsi_momentum`,nameFa:`Pine v5: تقاطع EMA 9/21 + ابر رنگی + RSI`,nameEn:`Pine v5: EMA 9/21 Cross + Cloud Fill + RSI`,descriptionFa:`اسکریپت استاندارد TradingView با رسم ابر EMA، رنگ پس‌زمینه روند و فیلتر مومنتوم RSI.`,descriptionEn:`TradingView Pine v5 script plotting dual EMAs with trend fill cloud and RSI momentum confirmation.`,language:`pine`,category:`Trend Momentum`,code:`//@version=5
strategy("Dollarino EMA 9/21 + RSI Momentum", overlay=true)

fastLen = input.int(9, title="Fast EMA")
slowLen = input.int(21, title="Slow EMA")
rsiLen = input.int(14, title="RSI Length")

emaFast = ta.ema(close, fastLen)
emaSlow = ta.ema(close, slowLen)
rsiVal = ta.rsi(close, rsiLen)

p1 = plot(emaFast, title="EMA 9", color=color.aqua, linewidth=2)
p2 = plot(emaSlow, title="EMA 21", color=color.yellow, linewidth=2)
fill(p1, p2, color=emaFast >= emaSlow ? color.new(color.aqua, 86) : color.new(color.red, 86))

longCond = ta.crossover(emaFast, emaSlow) and rsiVal > 48
shortCond = ta.crossunder(emaFast, emaSlow) and rsiVal < 52

bgcolor(longCond ? color.new(color.green, 82) : shortCond ? color.new(color.red, 82) : na)

strategy.entry("Long", strategy.long, when=longCond)
strategy.entry("Short", strategy.short, when=shortCond)
`},{id:`pine_bb_mean_reversion`,nameFa:`Pine v5: برگشت از باندهای بولینگر + پرکردن کانال`,nameEn:`Pine v5: Bollinger Mean Reversion + Channel Fill`,descriptionFa:`شناسایی اشباع خرید و فروش روی باند بولینگر ۲۰ با رنگ‌آمیزی کانال و فیلتر RSI.`,descriptionEn:`Mean-reversion entries at Bollinger Bands extremes with shaded band fill and RSI 14.`,language:`pine`,category:`Mean Reversion`,code:`//@version=5
strategy("Bollinger + RSI Reversal", overlay=true)

len = input.int(20, title="BB Period")
mult = input.float(2.0, title="Multiplier")
[bbMid, bbUpper, bbLower] = ta.bb(close, len, mult)
rsiVal = ta.rsi(close, 14)

pU = plot(bbUpper, title="BB Upper", color=color.red)
pM = plot(bbMid, title="BB Basis", color=color.blue)
pL = plot(bbLower, title="BB Lower", color=color.green)
fill(pU, pL, color=color.new(color.blue, 90))

longCond = ta.crossover(close, bbLower) and rsiVal < 40
shortCond = ta.crossunder(close, bbUpper) and rsiVal > 60

strategy.entry("BB Long", strategy.long, when=longCond)
strategy.entry("BB Short", strategy.short, when=shortCond)
`},{id:`pine_supertrend_breakout`,nameFa:`Pine v5: سوپرترند ATR + فیلتر تایم‌فریم بالاتر (MTF)`,nameEn:`Pine v5: SuperTrend ATR + MTF EMA 200`,descriptionFa:`تشخیص تغییر روند قطعی با سوپرترند و همسو کردن معاملات با request.security روی تایم‌فریم ۱ ساعته.`,descriptionEn:`Captures SuperTrend flips filtered by higher-timeframe request.security EMA.`,language:`pine`,category:`Trend Following`,code:`//@version=5
strategy("SuperTrend ATR + MTF EMA", overlay=true)

[stLine, stDir] = ta.supertrend(3.0, 10)
htfEma = request.security(syminfo.tickerid, "60", ta.ema(close, 50))

plot(stLine, title="SuperTrend", color=stDir > 0 ? color.lime : color.red, linewidth=2)
plot(htfEma, title="1H EMA 50", color=color.orange, linewidth=2)

longCond = stDir > 0 and stDir[1] < 0 and close > htfEma
shortCond = stDir < 0 and stDir[1] > 0 and close < htfEma

strategy.entry("ST Long", strategy.long, when=longCond)
strategy.entry("ST Short", strategy.short, when=shortCond)
`},{id:`py_dorna_ema_pullback`,nameFa:`Python: ربات روند EMA + ATR (سبک کوانت)`,nameEn:`Python: Quant EMA Pullback + Bollinger`,descriptionFa:`کد پایتون با ساختار Pandas-TA برای شکار پولبک روند و رسم خطوط روی چارت.`,descriptionEn:`Pandas-style Python strategy computing EMAs and RSI with live chart overlays.`,language:`python`,category:`Python Quant`,code:`# title: Python Quant EMA Pullback
import pandas as pd

def generate_signals(df):
    df['ema_fast'] = df['close'].ewm(span=12).mean()
    df['ema_slow'] = df['close'].ewm(span=26).mean()
    df['ema_trend'] = df['close'].ewm(span=100).mean()
    df['rsi'] = ta.rsi(df['close'], 14)

    plot("EMA 12", df['ema_fast'], "#38e1ff")
    plot("EMA 26", df['ema_slow'], "#e8c15a")
    plot("EMA 100", df['ema_trend'], "#a855f7")

    long_cond = crossover(df['ema_fast'], df['ema_slow']) & (df['close'] > df['ema_trend']) & (df['rsi'] > 45)
    short_cond = crossunder(df['ema_fast'], df['ema_slow']) & (df['close'] < df['ema_trend']) & (df['rsi'] < 55)

    df.loc[long_cond, 'signal'] = 1
    df.loc[short_cond, 'signal'] = -1
    return df
`},{id:`py_rsi_bb_scalper`,nameFa:`Python: اسکلپر بولینگر و RSI`,nameEn:`Python: Bollinger + RSI Scalper`,descriptionFa:`اسکریپت پایتون برای شکار بازگشت قیمت از لبه‌های بولینگر در تایم‌فریم‌های سریع.`,descriptionEn:`Fast Bollinger Band + RSI reversion Python bot.`,language:`python`,category:`Python Scalper`,code:`# title: Python Bollinger & RSI Scalper
def generate_signals(df):
    bb_mid, bb_upper, bb_lower = ta.bbands(df['close'], 20, 2.0)
    df['rsi'] = ta.rsi(df['close'], 14)

    plot("BB Upper", bb_upper, "#ff4d6d")
    plot("BB Mid", bb_mid, "#2b74ff")
    plot("BB Lower", bb_lower, "#10d9a3")

    df.loc[(df['close'] < bb_lower) & (df['rsi'] < 35), 'signal'] = 1
    df.loc[(df['close'] > bb_upper) & (df['rsi'] > 65), 'signal'] = -1
    return df
`},{id:`py_donchian_breakout`,nameFa:`Python: شکست کانال دونچیان (Breakout)`,nameEn:`Python: Donchian Channel Breakout`,descriptionFa:`استراتژی شکست سقف و کف ۲۰ کندل اخیر برای موج‌سواری روندهای قدرتمند.`,descriptionEn:`Classic Turtle-style 20-bar Donchian high/low breakout Python strategy.`,language:`python`,category:`Breakout`,code:`# title: Python Donchian Channel Breakout
def generate_signals(df):
    df['upper_ch'] = df['high'].rolling(20).max().shift(1)
    df['lower_ch'] = df['low'].rolling(20).min().shift(1)
    df['mid_ch'] = (df['upper_ch'] + df['lower_ch']) / 2

    plot("Donchian High", df['upper_ch'], "#10d9a3")
    plot("Donchian Low", df['lower_ch'], "#ff4d6d")

    df.loc[df['close'] > df['upper_ch'], 'signal'] = 1
    df.loc[df['close'] < df['lower_ch'], 'signal'] = -1
    return df
`},{id:`pine6_ichimoku_cloud`,nameFa:`Pine v6: ابر ایچیموکو کامل + فیل رنگی + سیگنال کومو`,nameEn:`Pine v6: Full Ichimoku Cloud + Kumo Twist Signals`,descriptionFa:`اسکریپت کامل Pine Script v6 برای رسم تنکان‌سن، کیجون‌سن و ابر سبز/قرمز کومو با ورود در شکست ابر.`,descriptionEn:`Pine Script v6 Ichimoku Cloud with Tenkan, Kijun, dynamic Kumo fill, and cloud breakout signals.`,language:`pine`,category:`Pine v6 Pro`,code:`//@version=6
strategy("Ichimoku Cloud Breakout v6", overlay=true)

convLen = input.int(9, title="Tenkan-sen")
baseLen = input.int(26, title="Kijun-sen")
spanBLen = input.int(52, title="Senkou Span B")

tenkan = math.avg(ta.lowest(low, convLen), ta.highest(high, convLen))
kijun = math.avg(ta.lowest(low, baseLen), ta.highest(high, baseLen))
spanA = math.avg(tenkan, kijun)
spanB = math.avg(ta.lowest(low, spanBLen), ta.highest(high, spanBLen))

plot(tenkan, title="Tenkan-sen", color=color.aqua, linewidth=1)
plot(kijun, title="Kijun-sen", color=color.orange, linewidth=2)
pA = plot(spanA, title="Senkou A", color=color.new(color.green, 30), linewidth=1)
pB = plot(spanB, title="Senkou B", color=color.new(color.red, 30), linewidth=1)
fill(pA, pB, color=spanA >= spanB ? color.new(color.green, 80) : color.new(color.red, 80))

bullCloud = ta.crossover(tenkan, kijun) and close > math.max(spanA, spanB)
bearCloud = ta.crossunder(tenkan, kijun) and close < math.min(spanA, spanB)

if bullCloud
    label.new(bar_index, low, text="KUMO ▲", style=label.style_label_up, color=color.green, textcolor=color.white)
    log.info("Bullish Ichimoku Breakout @ {0}", close)
if bearCloud
    label.new(bar_index, high, text="KUMO ▼", style=label.style_label_down, color=color.red, textcolor=color.white)
    log.info("Bearish Ichimoku Breakout @ {0}", close)

strategy.entry("Ichimoku Long", strategy.long, when=bullCloud)
strategy.entry("Ichimoku Short", strategy.short, when=bearCloud)
`},{id:`pine6_vwap_bands`,nameFa:`Pine v6: باندهای VWAP ± انحراف معیار + اسکلپ`,nameEn:`Pine v6: VWAP ± StdDev Bands & Mean Reversion`,descriptionFa:`اندیکاتور و استراتژی VWAP با باندهای ۱σ و ۲σ برای تشخیص نقاط اکسترمم و اسکلپ.`,descriptionEn:`Pine v6 VWAP with 1-sigma and 2-sigma deviation bands and reversion alerts.`,language:`pine`,category:`Pine v6 Pro`,code:`//@version=6
strategy("VWAP Deviation Bands v6", overlay=true)

mult = input.float(2.0, title="Band Multiplier")
vwapVal = ta.vwap(hlc3)
dev = ta.stdev(close, 20) * mult
upperBand = vwapVal + dev
lowerBand = vwapVal - dev

pV = plot(vwapVal, title="VWAP", color=color.yellow, linewidth=2)
pU = plot(upperBand, title="VWAP +2σ", color=color.new(color.red, 20), linewidth=1)
pL = plot(lowerBand, title="VWAP -2σ", color=color.new(color.lime, 20), linewidth=1)
fill(pV, pU, color=color.new(color.red, 90))
fill(pV, pL, color=color.new(color.green, 90))

rsiVal = ta.rsi(close, 14)
longSig = ta.crossover(close, lowerBand) and rsiVal < 42
shortSig = ta.crossunder(close, upperBand) and rsiVal > 58

strategy.entry("VWAP Long", strategy.long, when=longSig)
strategy.entry("VWAP Short", strategy.short, when=shortSig)
`},{id:`pine6_atr_trailing_stop`,nameFa:`Pine v6: تریلینگ استاپ ATR پویا + var History`,nameEn:`Pine v6: Dynamic ATR Trailing Stop (Stateful var)`,descriptionFa:`اسکریپت پیشرفته Pine v6 با حافظه تاریخی کندل‌های قبل برای دنبال کردن روند با تریلینگ استاپ ATR.`,descriptionEn:`Stateful Pine v6 ATR trailing stop using var historical tracking and trend flip barcolors.`,language:`pine`,category:`Pine v6 Pro`,code:`//@version=6
strategy("ATR Trailing Stop Engine v6", overlay=true)

atrLen = input.int(14, title="ATR Length")
atrMult = input.float(2.5, title="Multiplier")

xAtr = ta.atr(atrLen) * atrMult
var float trail = na
var int dir = 1

prevTrail = nz(trail[1], close)
if close > prevTrail and close[1] > prevTrail
    trail := math.max(prevTrail, close - xAtr)
else if close < prevTrail and close[1] < prevTrail
    trail := math.min(prevTrail, close + xAtr)
else
    trail := close > prevTrail ? close - xAtr : close + xAtr

dir := close > trail ? 1 : -1

plot(trail, title="ATR Trail", color=dir > 0 ? color.lime : color.red, linewidth=2)
barcolor(dir > 0 ? color.new(color.lime, 25) : color.new(color.red, 25))

bullFlip = dir == 1 and dir[1] == -1
bearFlip = dir == -1 and dir[1] == 1

if bullFlip
    log.info("ATR Trail Flip LONG @ {0}", close)
if bearFlip
    log.warning("ATR Trail Flip SHORT @ {0}", close)

strategy.entry("Trail Long", strategy.long, when=bullFlip)
strategy.entry("Trail Short", strategy.short, when=bearFlip)
`},{id:`pine6_polyline_zigzag`,nameFa:`Pine v6: زیگزاگ Polyline + خطوط پیوت حمایت و مقاومت`,nameEn:`Pine v6: Polyline ZigZag + Auto Pivot Levels`,descriptionFa:`استفاده از chart.point و polyline.new (ویژگی اختصاصی Pine v6) برای اتصال سقف‌ها و کف‌های بازار.`,descriptionEn:`Pine Script v6 showcase using UDTs, arrays, chart.point.from_index, and polyline.new.`,language:`pine`,category:`Pine v6 Pro`,code:`//@version=6
indicator("Polyline ZigZag & Pivot SR v6", overlay=true)

leftBars = input.int(6, title="Pivot Left")
rightBars = input.int(6, title="Pivot Right")

ph = ta.pivothigh(high, leftBars, rightBars)
pl = ta.pivotlow(low, leftBars, rightBars)

var pts = array.new<chart.point>()

if not na(ph)
    pts.push(chart.point.from_index(bar_index - rightBars, ph))
    line.new(bar_index - rightBars, ph, bar_index + 8, ph, color=color.new(color.red, 35), style=line.style_dotted)

if not na(pl)
    pts.push(chart.point.from_index(bar_index - rightBars, pl))
    line.new(bar_index - rightBars, pl, bar_index + 8, pl, color=color.new(color.lime, 35), style=line.style_dotted)

if barstate.islast and pts.size() >= 2
    polyline.new(pts, curved=false, closed=false, line_color=color.aqua, line_width=2)

plot(ta.kama(close, 14), title="KAMA (14)", color=color.yellow, linewidth=2)
`},{id:`pine6_macd_subpane`,nameFa:`Pine v6: اسیلاتور MACD + RSI (پنل مجزا پایین چارت)`,nameEn:`Pine v6: Dual Momentum Oscillator (Sub-Pane)`,descriptionFa:`رسم اسیلاتور مستقل در پنجره مجزای پایین چارت (overlay=false) با هیستوگرام دو رنگ و خط صفر.`,descriptionEn:`Sub-pane oscillator indicator (overlay=false) with MACD histogram, signal line, and hline thresholds.`,language:`pine`,category:`Oscillator v6`,code:`//@version=6
strategy("MACD + TSI Sub-Pane v6", overlay=false)

[macdLine, sigLine, hist] = ta.macd(close, 12, 26, 9)
tsiVal = ta.tsi(close, 13, 25)

hline(0, title="Zero Line", color=color.gray, linestyle=hline.style_dashed)
plot(hist, title="MACD Hist", color=hist >= 0 ? color.lime : color.red, style=plot.style_histogram)
plot(macdLine, title="MACD", color=color.aqua, linewidth=2)
plot(sigLine, title="Signal", color=color.orange, linewidth=2)

longCond = ta.crossover(macdLine, sigLine) and tsiVal > -10
shortCond = ta.crossunder(macdLine, sigLine) and tsiVal < 10

strategy.entry("MACD Long", strategy.long, when=longCond)
strategy.entry("MACD Short", strategy.short, when=shortCond)
`},{id:`pine6_udt_dashboard`,nameFa:`Pine v6: داشبورد چندتایم‌فریمی با Enum و Method`,nameEn:`Pine v6: Multi-TF Matrix Dashboard (UDT + Enum + Method)`,descriptionFa:`مثال مدرن Pine v6 با استفاده از type، enum، method و جدول تحلیلی همزمان روی ۳ تایم‌فریم.`,descriptionEn:`Modern Pine v6 script demonstrating enum, UDT type/method, and MTF table HUD.`,language:`pine`,category:`Pine v6 Pro`,code:`//@version=6
indicator("Multi-TF Trend Matrix v6", overlay=true)

enum Bias
    BULL = "BULLISH"
    BEAR = "BEARISH"

type TrendMetric
    string tfLabel
    float emaVal
    float rsiVal

method isBullish(TrendMetric self, float px) =>
    px > self.emaVal and self.rsiVal > 50

ema50 = ta.ema(close, 50)
ema200 = ta.ema(close, 200)
rsi14 = ta.rsi(close, 14)

htf1h = request.security(syminfo.tickerid, "60", ta.ema(close, 50))
htf4h = request.security(syminfo.tickerid, "240", ta.ema(close, 50))

plot(ema50, title="EMA 50", color=color.aqua, linewidth=2)
plot(ema200, title="EMA 200", color=color.purple, linewidth=2)
plot(htf4h, title="4H EMA 50", color=color.orange, linewidth=2)

var table panel = table.new(position.top_right, 2, 4, bgcolor=color.new(color.black, 18), border_color=color.aqua)
if barstate.islast
    mCur = TrendMetric.new(timeframe.period, ema50, rsi14)
    table.cell(panel, 0, 0, "MTF Matrix v6", text_color=color.aqua, bgcolor=color.new(color.blue, 60))
    table.cell(panel, 1, 0, mCur.isBullish(close) ? Bias.BULL : Bias.BEAR, text_color=mCur.isBullish(close) ? color.lime : color.red)
    table.cell(panel, 0, 1, "1H EMA 50", text_color=color.silver)
    table.cell(panel, 1, 1, close > htf1h ? "ABOVE" : "BELOW", text_color=close > htf1h ? color.lime : color.red)
    table.cell(panel, 0, 2, "4H EMA 50", text_color=color.silver)
    table.cell(panel, 1, 2, close > htf4h ? "ABOVE" : "BELOW", text_color=close > htf4h ? color.lime : color.red)
    table.cell(panel, 0, 3, "RSI (14)", text_color=color.silver)
    table.cell(panel, 1, 3, str.tostring(rsi14, "#.##"), text_color=color.yellow)
`}],X=e(n(),1),Z=r();function Q(e){return e===`dotted`?i.Dotted:e===`dashed`?i.Dashed:i.Solid}function $(e){if(e===`dashed`)return`6 4`;if(e===`dotted`)return`2 3`}function ie(e){switch(e){case`top_left`:return`top-2.5 left-2.5`;case`bottom_left`:return`bottom-8 left-2.5`;case`bottom_right`:return`bottom-8 right-16`;case`top_center`:return`top-2.5 left-1/2 -translate-x-1/2`;case`bottom_center`:return`bottom-8 left-1/2 -translate-x-1/2`;case`middle_left`:return`top-1/2 -translate-y-1/2 left-2.5`;case`middle_right`:return`top-1/2 -translate-y-1/2 right-16`;default:return`top-2.5 right-16`}}function ae({candles:e,levels:n,overlays:r,kbosOverlays:i,customOverlays:c,showVolume:l=!0,height:u=420}){let d=(0,X.useRef)(null),f=(0,X.useRef)(null),p=(0,X.useRef)(null),m=(0,X.useRef)(null),[h,g]=(0,X.useState)(()=>document.documentElement.classList.contains(`theme-light`)),[_,v]=(0,X.useState)(!0),[y,b]=(0,X.useState)(!0),[x,S]=(0,X.useState)(!0),[C,w]=(0,X.useState)(!1),[T,E]=(0,X.useState)(!0),[D,O]=(0,X.useState)(!0),[k,A]=(0,X.useState)(!0),j=!!(T&&c?.plots?.some(e=>e.overlay===!1&&e.points.length));(0,X.useEffect)(()=>{let e=new MutationObserver(()=>{g(document.documentElement.classList.contains(`theme-light`))});return e.observe(document.documentElement,{attributes:!0,attributeFilter:[`class`]}),()=>e.disconnect()},[]),(0,X.useEffect)(()=>{let g=d.current;if(!g)return;let v=e=>{let t=new Map;for(let n of e){let e=Number(n.time);Number.isFinite(e)&&t.set(e,n)}return Array.from(t.entries()).sort((e,t)=>e[0]-t[0]).map(([,e])=>e)},b=a(g,{width:Math.max(220,g.clientWidth||320),height:u,layout:{background:{type:s.Solid,color:h?`#ffffff`:`#060c1c`},textColor:h?`#4b6491`:`#96a9cf`},grid:{vertLines:{color:h?`rgba(12, 68, 200, 0.06)`:`rgba(120, 165, 255, 0.06)`},horzLines:{color:h?`rgba(12, 68, 200, 0.06)`:`rgba(120, 165, 255, 0.06)`}},crosshair:{mode:1},timeScale:{timeVisible:!0,borderColor:h?`rgba(12, 68, 200, 0.14)`:`rgba(120, 165, 255, 0.14)`},rightPriceScale:{borderColor:h?`rgba(12, 68, 200, 0.14)`:`rgba(120, 165, 255, 0.14)`,scaleMargins:{top:.08,bottom:l?.2:.08}}});m.current=b;let S=e[e.length-1]?.close??n?.entry??0,w=S>0?t(S):2,E=b.addCandlestickSeries({upColor:`#10D856`,downColor:`#f43f5e`,borderUpColor:`#10D856`,borderDownColor:`#f43f5e`,wickUpColor:`#10D856`,wickDownColor:`#f43f5e`,priceFormat:{type:`price`,precision:w,minMove:Number((10**-w).toFixed(w))}}),O=new Map;if(T&&c?.barcolors?.length)for(let e of c.barcolors)e.color&&O.set(e.time,e.color);let A=[];if(e.length>0){if(A=v(e.map(e=>({time:Math.floor(e.timestamp/1e3),open:e.open,high:e.high,low:e.low,close:e.close,volume:e.volume}))),E.setData(A.map(({time:e,open:t,high:n,low:r,close:i})=>{let a=O.get(Number(e));return a?{time:e,open:t,high:n,low:r,close:i,color:a,borderColor:a,wickColor:a}:{time:e,open:t,high:n,low:r,close:i}})),l){let e=b.addHistogramSeries({priceFormat:{type:`volume`},priceScaleId:``});e.priceScale().applyOptions({scaleMargins:{top:.84,bottom:0}}),e.setData(A.map(e=>({time:e.time,value:e.volume,color:e.close>=e.open?`rgba(16, 216, 86, 0.24)`:`rgba(244, 63, 94, 0.24)`})))}if(k&&(T&&c?.markers?.length||i?.markers?.length)){let e=v((T&&c?.markers?.length?c.markers:i?.markers??[]).map(e=>({time:e.time,position:e.position,color:e.color,shape:e.shape,text:e.text.includes(`BUY`)?`BUY`:e.text.includes(`SELL`)?`SELL`:e.text.slice(0,10)}))),t=A.length>=2?Math.max(60,Number(A[1].time)-Number(A[0].time)):900,n=Number(A[0]?.time??0),r=Number(A[A.length-1]?.time??0),a=Math.max(0,r-n),o=Math.max(t*10,Math.floor(a/12)),s=[];for(let t of e){let e=s[s.length-1];!e||Number(t.time)-Number(e.time)>=o?s.push(t):s[s.length-1]=t}E.setMarkers(s)}b.timeScale().fitContent()}if(T&&c?.plots?.length)for(let e of c.plots)e.overlay!==!1&&e.points.length&&(e.style===`histogram`||e.style===`columns`?b.addHistogramSeries({color:e.color||`#38e1ff`,priceLineVisible:!1,title:e.title}).setData(v(e.points.map(e=>({time:e.time,value:e.value,...e.color?{color:e.color}:{}})))):e.style===`area`?b.addAreaSeries({lineColor:e.color||`#38e1ff`,topColor:`rgba(56,225,255,0.22)`,bottomColor:`rgba(56,225,255,0.02)`,lineWidth:e.linewidth||2,priceLineVisible:!1,title:e.title}).setData(v(e.points.map(e=>({time:e.time,value:e.value})))):b.addLineSeries({color:e.color||`#38e1ff`,lineWidth:Math.max(1,Math.min(4,e.linewidth||2)),lineType:e.style===`stepline`?o.WithSteps:o.Simple,priceLineVisible:!1,title:e.title}).setData(v(e.points.map(e=>({time:e.time,value:e.value,...e.color?{color:e.color}:{}})))));if(T&&c?.hlines?.length)for(let e of c.hlines)e.overlay!==!1&&E.createPriceLine({price:e.price,color:e.color||`#94a3b8`,lineWidth:Math.max(1,Math.min(4,e.linewidth||1)),lineStyle:Q(e.linestyle),axisLabelVisible:!0,title:e.title});if((C||!i&&r)&&(r?.ema20?.length&&b.addLineSeries({color:`#1464F6`,lineWidth:1,priceLineVisible:!1,lastValueVisible:!1}).setData(v(r.ema20.map(e=>({time:e.time,value:e.value})))),r?.ema50?.length&&b.addLineSeries({color:`#FF8A00`,lineWidth:1,priceLineVisible:!1,lastValueVisible:!1}).setData(v(r.ema50.map(e=>({time:e.time,value:e.value})))),r?.ema200?.length&&b.addLineSeries({color:`#8b5cf6`,lineWidth:2,priceLineVisible:!1,lastValueVisible:!1}).setData(v(r.ema200.map(e=>({time:e.time,value:e.value}))))),_&&i?.closeSeriesAlt?.length&&i?.openSeriesAlt?.length&&(b.addLineSeries({color:`#10D856`,lineWidth:2,priceLineVisible:!1,lastValueVisible:!1,title:`KBOs Close`}).setData(v(i.closeSeriesAlt.map(e=>({time:e.time,value:e.value})))),b.addLineSeries({color:`#f43f5e`,lineWidth:2,priceLineVisible:!1,lastValueVisible:!1,title:`KBOs Open`}).setData(v(i.openSeriesAlt.map(e=>({time:e.time,value:e.value}))))),y&&i?.demaAtr?.length&&b.addLineSeries({lineWidth:2,priceLineVisible:!1,lastValueVisible:!1,title:`DEMA ATR`}).setData(v(i.demaAtr.map(e=>({time:e.time,value:e.value,color:e.trend===`BULL`?`#10D856`:`#f43f5e`})))),x&&i?.almaRibbon?.bands?.length)for(let e of i.almaRibbon.bands)e.points.length&&b.addLineSeries({color:e.color,lineWidth:1,priceLineVisible:!1,lastValueVisible:!1}).setData(v(e.points.map(e=>({time:e.time,value:e.value}))));let j=(e,t,n)=>{e&&Number.isFinite(e)&&E.createPriceLine({price:e,color:n,lineWidth:2,lineStyle:2,axisLabelVisible:!0,title:t})};n&&(j(n.entry,`ENTRY`,`#1464F6`),j(n.stopLoss,`STOP LOSS`,`#f43f5e`),j(n.tp1,`TP1`,`#10D856`),j(n.tp2,`TP2`,`#FF8A00`),j(n.tp3,`TP3`,`#f97316`),n.supports?.forEach((e,t)=>j(e,`S${t+1}`,`#06b6d4`)),n.resistances?.forEach((e,t)=>j(e,`R${t+1}`,`#8b5cf6`)));let M=A.length>=2?Math.max(60,Number(A[1].time)-Number(A[0].time)):900,N=Number(A[0]?.time??0),P=Number(A[A.length-1]?.time??0),F=(e,t)=>{let n=b.timeScale().timeToCoordinate(e);if(n!==null&&Number.isFinite(n))return n;if(A.length>=2){if(e>P){let n=b.timeScale().timeToCoordinate(P),r=b.timeScale().timeToCoordinate(P-M);if(n!==null&&r!==null){let t=Math.max(1,n-r);return n+(e-P)/M*t}return t-60}if(e<N)return 0}return null},I=()=>{let e=f.current;if(!e)return;if(!T||!D||!c){e.replaceChildren();return}let t=g.clientWidth||600,n=u;e.setAttribute(`viewBox`,`0 0 ${t} ${n}`);let r=document.createDocumentFragment(),i=(e,t)=>{let n=document.createElementNS(`http://www.w3.org/2000/svg`,e);for(let[e,r]of Object.entries(t))r!==void 0&&n.setAttribute(e,String(r));return n};for(let e of c.bgcolors||[]){let a=F(e.time,t);a===null||a<-20||a>t||r.appendChild(i(`rect`,{x:a-3,y:0,width:6,height:n,fill:e.color}))}for(let e of c.fills||[]){if(e.overlay===!1||e.points.length<2)continue;let n=[],a=[];for(let r of e.points){let e=F(r.time,t),i=E.priceToCoordinate(r.top),o=E.priceToCoordinate(r.bottom);e!==null&&i!==null&&o!==null&&(n.push(`${e.toFixed(1)},${i.toFixed(1)}`),a.unshift(`${e.toFixed(1)},${o.toFixed(1)}`))}n.length>=2&&r.appendChild(i(`polygon`,{points:[...n,...a].join(` `),fill:e.color}))}for(let e of c.boxes||[]){let n=E.priceToCoordinate(e.top),a=E.priceToCoordinate(e.bottom);if(n===null||a===null)continue;let o=F(e.leftTime,t),s=F(e.rightTime,t);(e.extend===`right`||e.extend===`both`)&&(s=t-58),(e.extend===`left`||e.extend===`both`)&&(o=0),o===null&&(o=0),s===null&&(s=Math.min(t-60,o+64));let c=Math.min(o,s),l=Math.max(8,Math.abs(s-o)),u=Math.min(n,a),d=Math.max(4,Math.abs(a-n));if(!(c+l<0||c>t)&&(r.appendChild(i(`rect`,{x:c.toFixed(1),y:u.toFixed(1),width:l.toFixed(1),height:d.toFixed(1),rx:3,fill:e.bgcolor||`rgba(43,116,255,0.16)`,stroke:e.borderColor||`#2b74ff`,"stroke-width":e.borderWidth??1,"stroke-dasharray":$(e.borderStyle)})),e.text&&d>=10&&l>=24)){let t=i(`text`,{x:(c+5).toFixed(1),y:(u+Math.min(d-3,12)).toFixed(1),fill:e.textColor||e.borderColor||`#e2e8f0`,"font-size":10,"font-weight":700});t.textContent=e.text.slice(0,22),r.appendChild(t)}}for(let e of c.lines||[]){let n=E.priceToCoordinate(e.y1),a=E.priceToCoordinate(e.y2);if(n===null||a===null)continue;let o=F(e.x1Time,t),s=F(e.x2Time,t);(e.extend===`right`||e.extend===`both`)&&(s=t-58),(e.extend===`left`||e.extend===`both`)&&(o=0),o!==null&&s!==null&&r.appendChild(i(`line`,{x1:o.toFixed(1),y1:n.toFixed(1),x2:s.toFixed(1),y2:a.toFixed(1),stroke:e.color||`#38e1ff`,"stroke-width":e.width??2,"stroke-dasharray":$(e.style)}))}for(let e of c.polylines||[]){let n=[];for(let r of e.points){let e=F(r.time,t),i=E.priceToCoordinate(r.price);e!==null&&i!==null&&n.push({x:e,y:i})}if(n.length<2)continue;let a=`M ${n[0].x.toFixed(1)} ${n[0].y.toFixed(1)}`;if(e.curved&&n.length>=3){for(let e=1;e<n.length-1;e++){let t=(n[e].x+n[e+1].x)/2,r=(n[e].y+n[e+1].y)/2;a+=` Q ${n[e].x.toFixed(1)} ${n[e].y.toFixed(1)} ${t.toFixed(1)} ${r.toFixed(1)}`}let e=n[n.length-1];a+=` L ${e.x.toFixed(1)} ${e.y.toFixed(1)}`}else for(let e=1;e<n.length;e++)a+=` L ${n[e].x.toFixed(1)} ${n[e].y.toFixed(1)}`;e.closed&&(a+=` Z`),r.appendChild(i(`path`,{d:a,fill:e.fillColor||(e.closed?`rgba(56,225,255,0.12)`:`none`),stroke:(e.width??2)>0?e.color||`#38e1ff`:`none`,"stroke-width":e.width??2,"stroke-dasharray":$(e.style),"stroke-linejoin":`round`,"stroke-linecap":`round`}))}for(let e of c.labels||[]){let n=F(e.time,t),a=E.priceToCoordinate(e.price);if(n===null||a===null||n<4||n>t-40)continue;let o=(e.text||``).slice(0,18);if(!o)continue;let s=Math.max(26,o.length*6.5+10),c=e.style===`label_up`||e.yloc===`belowbar`?a+5:a-16-5,l=n-s/2;r.appendChild(i(`rect`,{x:l.toFixed(1),y:c.toFixed(1),width:s.toFixed(1),height:16,rx:4,fill:e.color||`#2b74ff`}));let u=i(`text`,{x:n.toFixed(1),y:(c+11.5).toFixed(1),"text-anchor":`middle`,fill:e.textcolor||`#ffffff`,"font-size":9.5,"font-weight":800});u.textContent=o,r.appendChild(u)}e.replaceChildren(r)},L=()=>requestAnimationFrame(I);L(),b.timeScale().subscribeVisibleTimeRangeChange(L);let R=null,z=p.current,B=(c?.plots||[]).filter(e=>e.overlay===!1&&e.points.length);if(T&&z&&B.length>0){R=a(z,{width:Math.max(280,z.clientWidth||600),height:135,layout:{background:{type:s.Solid,color:h?`#f8fafc`:`#050915`},textColor:h?`#4b6491`:`#96a9cf`},grid:{vertLines:{color:h?`rgba(12, 68, 200, 0.05)`:`rgba(120, 165, 255, 0.05)`},horzLines:{color:h?`rgba(12, 68, 200, 0.05)`:`rgba(120, 165, 255, 0.05)`}},timeScale:{timeVisible:!0,borderColor:`rgba(120,165,255,0.12)`},rightPriceScale:{borderColor:`rgba(120,165,255,0.12)`}});let e=null;for(let t of B)if(t.style===`histogram`||t.style===`columns`){let n=R.addHistogramSeries({color:t.color||`#38e1ff`,title:t.title});n.setData(v(t.points.map(e=>({time:e.time,value:e.value,...e.color?{color:e.color}:{}})))),e||=n}else{let n=R.addLineSeries({color:t.color||`#38e1ff`,lineWidth:2,title:t.title});n.setData(v(t.points.map(e=>({time:e.time,value:e.value})))),e||=n}if(e&&c?.hlines?.length)for(let t of c.hlines)e.createPriceLine({price:t.price,color:t.color||`#94a3b8`,lineWidth:1,lineStyle:Q(t.linestyle),axisLabelVisible:!0,title:t.title});R.timeScale().fitContent()}let V=new ResizeObserver(()=>{g&&g.clientWidth>0&&(b.applyOptions({width:g.clientWidth}),L()),z&&R&&z.clientWidth>0&&R.applyOptions({width:z.clientWidth})});return V.observe(g),()=>{V.disconnect();try{b.timeScale().unsubscribeVisibleTimeRangeChange(L)}catch{}try{b.remove()}catch{}if(R)try{R.remove()}catch{}}},[e,n,r,i,c,l,u,_,y,x,C,T,D,k,h]);let M=!!(c&&((c.boxes?.length||0)>0||(c.lines?.length||0)>0||(c.labels?.length||0)>0||(c.fills?.length||0)>0||(c.polylines?.length||0)>0||(c.tables?.length||0)>0));return(0,Z.jsxs)(`div`,{className:`space-y-2`,children:[(i||c)&&(0,Z.jsxs)(`div`,{className:`flex flex-wrap items-center gap-1.5 text-[10px]`,children:[c&&(0,Z.jsxs)(`button`,{type:`button`,onClick:()=>E(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${T?`btn-lime`:`surface-soft text-dim`}`,children:[c.language?`${c.language.toUpperCase()} · `:``,c.title]}),M&&(0,Z.jsx)(`button`,{type:`button`,onClick:()=>O(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${D?`btn-cobalt`:`surface-soft text-dim`}`,children:`TV Graphics (Box/Label/Table)`}),(0,Z.jsx)(`button`,{type:`button`,onClick:()=>v(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${_?`btn-emerald`:`surface-soft text-dim`}`,children:`KBOs HTF`}),(0,Z.jsx)(`button`,{type:`button`,onClick:()=>b(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${y?`btn-cobalt`:`surface-soft text-dim`}`,children:`DEMA ATR`}),(0,Z.jsx)(`button`,{type:`button`,onClick:()=>S(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${x?`banner-cobalt-soft text-brand`:`surface-soft text-dim`}`,children:`RLA MA Ribbon`}),(0,Z.jsx)(`button`,{type:`button`,onClick:()=>A(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${k?`btn-cobalt`:`surface-soft text-dim`}`,children:`BUY/SELL Arrows`}),r&&(0,Z.jsx)(`button`,{type:`button`,onClick:()=>w(e=>!e),className:`px-2.5 py-1 rounded-lg border font-bold transition ${C?`bg-[#FF8A00]/15 text-flame border-[#FF8A00]/40`:`surface-soft text-dim`}`,children:`EMA 20/50/200`})]}),(0,Z.jsxs)(`div`,{className:`relative w-full rounded-2xl overflow-hidden border`,children:[(0,Z.jsx)(`div`,{ref:d,className:`w-full`}),(0,Z.jsx)(`svg`,{ref:f,className:`pointer-events-none absolute inset-0 w-full h-full z-10`}),T&&D&&c?.tables?.map((e,t)=>{let n=Array.from({length:e.rows},()=>Array.from({length:e.columns},()=>void 0));for(let t of e.cells)t.row>=0&&t.row<e.rows&&t.col>=0&&t.col<e.columns&&(n[t.row][t.col]=t);return(0,Z.jsx)(`div`,{dir:`ltr`,style:{background:e.bgcolor,borderColor:e.borderColor,borderWidth:e.borderWidth??1},className:`pointer-events-none absolute z-20 rounded-xl border backdrop-blur-md shadow-lg overflow-hidden text-[10px] font-mono ${ie(e.position)}`,children:(0,Z.jsx)(`table`,{className:`border-collapse`,children:(0,Z.jsx)(`tbody`,{children:n.map((t,n)=>(0,Z.jsx)(`tr`,{children:t.map((t,n)=>(0,Z.jsx)(`td`,{style:{background:t?.bgcolor&&t.bgcolor!==`transparent`?t.bgcolor:void 0,color:t?.textColor||`#e2e8f0`,borderColor:e.borderColor},className:`px-2 py-1 border border-white/10 whitespace-nowrap font-bold`,children:t?.text??``},n))},n))})})},`tv_tbl_${t}`)})]}),j&&(0,Z.jsx)(`div`,{className:`w-full rounded-2xl overflow-hidden border`,children:(0,Z.jsx)(`div`,{ref:p,className:`w-full`})})]})}export{E as A,F as C,q as D,j as E,u as M,c as O,D as S,V as T,K as _,R as a,J as b,B as c,A as d,H as f,G as g,W as h,I as i,T as j,_ as k,O as l,N as m,re as n,ee as o,z as p,L as r,U as s,ae as t,ne as u,Y as v,P as w,M as x,k as y};