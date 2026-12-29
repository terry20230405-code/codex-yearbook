// Pure rendering: the generated HTML remains readable without JavaScript.
export function renderReport(d){
const art='<svg class="art" viewBox="-400 -400 800 800" fill="none" stroke="currentColor" stroke-width="3">'+Array.from({length:76},(_,i)=>'<ellipse rx="'+(168+i*.85)+'" ry="'+(49+i*1.42)+'" cx="128" transform="rotate('+(i*4.74)+') rotate('+(i*1.9)+' 128 0)"/>').join('')+'</svg>'

function heat(print=false){let h='<div class=heat>';for(let i=-offset;i<yearDays;i++){let key=new Date(Date.UTC(y,0,1+i)).toISOString().slice(5,10),n=d.days[key]||0;h+='<div class=day title="'+key+' · '+n+' 条" style="background:'+(i<0||i>=yearDays?'transparent':print?'rgba(20,21,17,'+(n?Math.min(1,.32+Math.sqrt(n)/12):.09)+')':['#e6ddd0','#f3c4a9','#ed956d','#c5522f','#7e2f1c'][!n?0:n<10?1:n<30?2:n<70?3:4])+'"></div>'}return h+'</div>'}
function bars(a,n){return '<div class=chart>'+Array.from({length:n},(_,i)=>{let j=n==12?i+1:i,v=a[j]||0,m=Math.max(...Object.values(a));return '<div title="'+j+(n==12?' 月':' 时')+' · '+v+' 条" class="bar '+(v==m?'hot':'')+'" style="height:'+v/m*100+'%"><i>'+(n==12||v==m?v:'')+'</i><span>'+(n==12||j%3==0?j:'')+'</span></div>'}).join('')+'</div>'}
function lines(a){return a.map(([k,v])=>'<div class="line row" style="--w:'+v/a[0][1]*100+'%">'+(k=='undefined'?'未标记':esc(k))+'<b>'+v.toLocaleString()+'</b></div>').join('')}
let pages=[]
function page(c,k,h,body){pages.push('<section class="'+c+'"><small>'+k+'</small><h2>'+h+'</h2>'+body+'</section>')}
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const rank=o=>Object.entries(o).sort((a,b)=>b[1]-a[1])
const fmt=n=>n.toLocaleString('en-US')
const pct=n=>(n*100/d.num).toFixed(1)+'%'
const y=d.year, dates=Object.keys(d.days).sort(),firstDay=new Date(Date.UTC(y,0,1))
const offset=(firstDay.getUTCDay()+6)%7, yearDays=(Date.UTC(y+1,0,1)-firstDay)/86400000
let streak=0,run=0,prev=-Infinity
for(const date of dates){
 const now=Date.parse(y+'-'+date)
 run=now-prev===86400000?run+1:1
 streak=Math.max(streak,run);prev=now
}
const [best,count]=rank(d.days)[0],[month,mc]=rank(d.months)[0],[hour,hc]=rank(d.hours)[0]
const models=rank(d.models),projects=rank(d.projects),words=rank(d.words)
const projectSummary=d.projectSummary||{repositories:0,appProjects:0,directories:projects.length,conversations:0,unassigned:0}
const projectCount=projectSummary.repositories+projectSummary.appProjects
const [input,cached,output]=d.tokens,total=input+output
const shares=[cached, input-cached,output].map(n=>n/Math.max(total,1)*100)
const split=rows=>'<div class=cols>'+[rows.slice(0,5),rows.slice(5,10)].map(a=>'<div>'+lines(a)+'</div>').join('')+'</div>'
const firstLabel=(o)=>esc(o[0][0])
const night=Object.entries(d.hours).reduce((n,[h,v])=>n+(+h>=22||+h<5?v:0),0)
const awardData=night>d.num*.4?['深夜','探索者','夜深了，还有一个想法想试试。']:
 (d.words['为什么']||0)+(d.words.explain||0)>d.num*.06?['追问到底','的实践派','愿你把好奇心带进下一次实验。']:
 streak>=14?['持之以恒','的创造者','最长的那一次，你连续来了 '+streak+' 天。']:
 projectCount>=5?['多线并行','的探索者','今年，你在 '+projectCount+' 个项目里留下了足迹。']:
 ['动手','实验家','这一年，你和 Codex 的故事从 '+dates[0]+' 开始。']
const info='<p>'+(d.demo?'演示数据均为虚构。':'按生成设备的本地时间统计 '+y+' 年。')+'扫描 '+d.files+' 份日志，解析异常 '+d.errors+' 处。按回合 ID 去重，排除已识别的子智能体。项目优先使用本机 Codex 保存的项目名称与会话归属，再按日志中的 Git 仓库信息及本地仓库根目录归类；子目录与同一远端仓库合并。同名的不同项目分别统计。无法确认仓库的普通目录标为工作目录，普通会话与项目资料缺失分别统计。每条消息中，同一个预设词只计一次。</p><p>用量来自 '+d.measured+' 份有累计计数的日志，按年内最后一次累计值减去年初前的最后一次计数估算。分支继承、计数重置或记录缺失会影响结果。缓存已计入输入。自填单价只供试算。称号按活跃时间、用词、连续天数和项目数依次匹配。</p>'
page('red cover opening',esc(d.name)+'　/　'+y,'',art+'<h1>Codex<br>年度报告</h1><button class="begin js-only" onclick="go(1)">开启我的年度报告<span aria-hidden="true">→</span></button>')
page('','01　/　活跃日历','最长连续使用 <span class=ink>'+streak+' 天</span>','<p>'+dates.length+' 个活跃日，'+fmt(d.sessions)+' 个会话，共 '+fmt(d.num)+' 条消息。<br>'+best+' 这一天发了 '+fmt(count)+' 条。</p>'+heat()+'<div class="row hint"><span>1 月　→　12 月</span></div>')
page('dark','02　/　每月消息','最忙的是 <strong>'+month+' 月</strong>','<p>这个月发了 '+fmt(mc)+' 条消息，占全年记录的 '+pct(mc)+'。</p>'+bars(d.months,12))
page('dark','03　/　常用时段','<strong>'+hour+' 点</strong>发的消息最多','<p>这一小时累计 '+fmt(hc)+' 条消息。</p>'+bars(d.hours,24))
page('','04　/　项目与工作目录',projects.length?'识别到 <span class=ink>'+projectCount+'</span> 个项目':projectSummary.conversations?'这些记录主要是普通会话':'这些记录缺少项目资料',
 '<p>'+projectSummary.appProjects+' 个 Codex 项目，'+projectSummary.repositories+' 个仓库项目，'+projectSummary.directories+' 个其他工作目录。'+(projects.length?'<br>消息最多的是 '+firstLabel(projects)+'，共 '+fmt(projects[0][1])+' 条消息。':'')+'</p>'+split(projects)+
 '<p class=hint>普通会话 '+fmt(projectSummary.conversations)+' 条消息。'+(projectSummary.unassigned?'另有 '+fmt(projectSummary.unassigned)+' 条消息缺少项目资料。':'')+'以上消息均计入全年总数。项目名称优先使用本机保存的名称；没有项目记录时按仓库或工作目录归类。</p>')
page('lime','05　/　常用词',words.length?'「'+words.slice(0,2).map(x=>esc(x[0])).join('」和「')+'」':'你的用词',split(words)+'<p>'+(d.again?'有 '+d.again+' 次，你只写了「继续」。':words.length?'有 '+words[0][1]+' 条消息提到「'+firstLabel(words)+'」。':'这份记录没有匹配到预设词。')+'</p>')
page('','06　/　常用模型','<span class=ink>'+firstLabel(models)+'</span>',split(models)+'<p>这个标签对应 '+fmt(models[0][1])+' 条消息，占 '+pct(models[0][1])+'。</p>')
page('dark','07　/　用量',total?'累计约 <strong>'+fmt(total)+'</strong> Token':'暂无 Token 记录',total?'<p>输入中约 '+(100*cached/Math.max(input,1)).toFixed(1)+'% 来自缓存。</p><div class="usage-track"><div class="usage-fill" style="background:linear-gradient(90deg,#c8532f '+shares[0]+'%,#edab82 '+shares[0]+'% '+(100-shares[2])+'%,#342a22 0)"></div></div><p class=hint>缓存输入 '+fmt(cached)+' · 非缓存输入 '+fmt(input-cached)+' · 输出 '+fmt(output)+'</p><div class="js-only"><div class=hint>API 费用试算（美元 / 百万 Token）</div><div style="display:flex;gap:12px;margin:12px 0">'+['缓存输入','非缓存输入','输出'].map(k=>'<label>'+k+'<input type=number min=0 step=any placeholder="美元" oninput="cost()"></label>').join('')+'</div><div id=price class=hint></div></div>':'<p>日志中没有可用的累计计数。</p>')
page('red cover finale','08　/　年度称号','',art+'<h1><button class="unlock js-only" aria-label="揭晓年度称号" aria-expanded="false" aria-controls="titleCard" onclick="award(this)"><span>揭晓</span><br>年度称号</button><span id="titleCard" role="status"><strong><span style="display:block;color:var(--ink)">' +awardData[0]+'</span><span style="display:block">'+awardData[1]+'</span></strong></span></h1><p class="wish" aria-hidden="false">'+awardData[2]+'</p>')
return {pages:pages.join(''),info,title:y+' Codex 年度报告',header:'CODEX　/　'+y+(d.demo?'　虚构演示':'')}}
