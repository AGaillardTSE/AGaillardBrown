/* The new evidence is loaded separately. Never replace the existing dashboard or renumber figures. */
const markets=(()=>{
 const {charts,pages,live,aliases,eu,reuse}=firmReview;
 const key='marketAtlas', choices={}, idList=Object.keys(pages);
 const codes=Object.fromEntries(Object.entries(countryName).map(([c,n])=>[n,c]));
 const names=[...new Set(idList.map(k=>pages[k].n))].sort((a,b)=>a.localeCompare(b,'en'));
 const order=['Transfers','Size & wealth','Firm age & entry','Industry mismatch','Geography','Trading & models','European comparisons'];
 const getID=()=>aliases[here]||here, page=()=>pages[getID()], special=()=>!!page()||here===key;
 const get=(n,t)=>idList.filter(k=>pages[k].n===n&&(!t||pages[k].t===t)).sort((a,b)=>t==='European comparisons'?parseInt(pages[a].name)-parseInt(pages[b].name):0);
 const topics=n=>order.filter(t=>get(n,t).length);
 const match=(n,p)=>get(n,p?.t).find(k=>pages[k].name===p?.name)||get(n,p?.t||topics(n)[0])[0]||get(n,topics(n)[0])[0];
 const anchor=(r,t,on=false)=>'<a href="#'+r+'"'+(on?' aria-current="page"':'')+'>'+E(t)+'</a>';
 const button=(id,label)=>'<button type="button" class="reviewLink" onclick="markets.find(\''+id+'\')">'+E(label)+'</button>';
 const opt=(id,txt,sel)=>'<option value="'+E(id)+'"'+(sel?' selected':'')+'>'+E(txt)+'</option>';
 const defaults=['France','Germany','Italy','Norway'];
 const state={level:9,countries:defaults,metric:0,rate:3};
 const ids=(n,d)=>eu[n]?.[d];
 const source=(n,d,i)=>charts[ids(n,d)[i]];
 const targets=Object.fromEntries([0,9,22,46].flatMap(d=>[0,1,2,3].map(i=>['T'+(7800+4*d+i),[d,i]])));
 const initialRegion=setRegion,renderOld=render,switchOld=switchCountry,projectOld=switchProject,barOld=topicBar,namesOld=plotNames,filenameOld=filename,controlsOld=controls;
 for(const [k,p] of Object.entries(pages)){
  if(Object.hasOwn(labels,k))throw Error('Country page collides with '+k);
  labels[k]=p.name;
 }
 for(const [k,r] of Object.entries(aliases)){if(Object.hasOwn(labels,k))throw Error('Duplicate route '+k);labels[k]=labels[r]}
 labels[key]='Compare industry mix';
 setRegion=function(){
  const before=here,p=page();
  if(special())here=home[codes[p?.n]]||'international';
  initialRegion();here=before;
  if(second)return;
  const external=!!p&&!codes[p.n];
  if(here===key||external)sections=sections.slice(0,1);
  sections[0].push([key,labels[key]]);
  if(!icon[-1])icon[-1]=icon[2];
  const n=p?.n||(here===key?null:countryName[country]);
  if(n&&topics(n).length){
   const group=topics(n).map(t=>[p?.t===t?here:get(n,t)[0],t]);
   sections.splice(1,0,[E(n)+' · Evidence',...group])
  }
  if(special()){
   $('header').className='mast intlTop summaryTop fullSample marketActive';$('refs').hidden=true;
   if($('keyPlaceholder')){$('keyPlaceholder').hidden=true;$('country').value=codes[n]||''}
  }
 };
 switchProject=function(b){if(b&&special()&&!codes[page()?.n])return go('multipleIntl');return projectOld(b)};
 switchCountry=function(c){const n=countryName[c];if(special()&&names.includes(n))return go(match(n,page()));return switchOld(c)};
 plotNames=function(){return page()?[page().n,page().t,page().name].join(' · '):here===key?'International · '+views[key]:namesOld()};
 filename=function(title){return special()?[page()?.n||'International',here,views[here],title].join('_').replace(/[^a-zA-Z0-9_]+/g,'_'):filenameOld(title)};
 const near={usMismatch:['usIndustry','usBDSLongrunmismatch','usBDSWeightedmismatch'],usTransfers:['usSurvey','usSurveyTransfersperincumbent','usSurveyWealth'],usEmployers:['usBDSEmployerstocks','usBDSQWIcheck'],usAging:['usBDS','usIndustryAgeresponse'],mismatch:['noIndustryAgeandindustries','noIndustryWeightedmismatch'],transfers:['noSurvey','noSurveyIndexedtransfers'],aging:['noIndustry','noIndustryTradingmodel'],finance:['noSizeGap'],frTransfers:['frSurvey','frIndustryEmployertransfers'],frCompanies:['frIndustry','frIndustryIndustrycoverage'],frAging:['frIndustryAgeandindustries'],international:[key,'usSurveyTransfersperincumbent','frIndustry','noIndustry']};
 topicBar=function(){
  const orig=barOld();
  if(second||!near[here])return orig;
  return orig+'<div class="reviewLinks"><strong>Related evidence</strong>'+near[here].filter(k=>labels[k]).map(k=>anchor(k,labels[k])).join('')+'</div>'
 };
 // Use the site's own live series. Load their matching sample, including the acquirer filter.
 function find(requested){
  const raw=String(requested).trim().toUpperCase(),id=reuse[raw]||raw;
  let to,slot=-1;
  if(live[id]){
   const [r,v,w]=live[id]; to=id==='T0003'?'transferResults':r;
   if(id==='T0003')summaryPicks.T3={country:'Norway',view:0};
   mode='all';who=w;metrics={};$('cut').value='';$('emp').value='';views[to]=v;
   slot=id==='T0003'?2:0;
  }else if(charts[id]){
   to=charts[id].route;slot=pages[to].groups.findIndex(g=>g[1].includes(id));choices[to+'-'+slot]=id;
  }else if(targets[id]){
   const [d,i]=targets[id];state.level=d;if(i<2)state.metric=i;else if(d<=9)state.rate=i;
   slot=i<2?0:(i===2&&d>9?1:d>9?2:1);to=key
  }else{
   const msg=$('reviewStatus');if(msg)msg.textContent='No proposed plot or linked result has this ID.';return false
  }
  const aim=()=>{if(here!==to)return;
   const index=currentCharts.findIndex(c=>c.plotID===id);
   if(index<0)return;
   const card=$(isKeyPage()?'result'+index:'chartCard'+index);
   if(card?.hidden)return pointToClosed(id);
   if(card){card.style.scrollMarginTop='calc(var(--bar, 68px) + 20px)';card.scrollIntoView?.({block:'start'})}
   const msg=$('reviewStatus');if(msg&&raw!==id)msg.textContent=raw+' is covered by '+id+'.';
  };
  if(typeof requestAnimationFrame==='function'){
   if(location.hash==='#'+to)requestAnimationFrame(aim);
   else window.addEventListener('hashchange',()=>requestAnimationFrame(aim),{once:true})
  }
  go(to);return true
 }
 function top(p){
  const countrySelect='<label>Country<select aria-label="Country evidence" onchange="go(this.value)">'+(!p?'<option value="" disabled selected>Explore a country</option>':'')+names.map(n=>opt(match(n,p),n,n===p?.n)).join('')+'</select></label>';
  const topicsSelect=p?'<label>Topic<select aria-label="Evidence topic" onchange="go(this.value)">'+topics(p.n).map(t=>opt(get(p.n,t)[0],t,t===p.t)).join('')+'</select></label>':'';
  const finder='<form onsubmit="markets.find(this.elements.code.value);return false"><input name="code" placeholder="Plot ID" aria-label="Proposed or linked plot ID" maxlength="5"><button type="submit">Find</button></form>';
  const guide='<nav class="reviewNav">'+countrySelect+topicsSelect+(p?anchor(key,'Compare countries'):anchor('international','All comparisons'))+finder+'</nav><div id="reviewStatus" role="status"></div>';
  if(!p)return guide+'<div class="reviewLinks"><strong>National studies</strong>'+anchor('usSurveyTransfersperincumbent','US · SCF and BDS')+anchor('noIndustryTradingmodel','Norway · Control changes')+anchor('frIndustryEmployertransfers','France · Employer links')+anchor('ukSurvey','UK · Share control')+'</div>';
  const across=get(p.n,p.t);
  return guide+(across.length>1?'<nav class="reviewTabs" aria-label="Study">'+across.map(k=>anchor(k,pages[k].name,getID()===k)).join('')+'</nav>':'')
 }
 controls=function(c,i){
  if(!special()||!c.picker)return controlsOld(c,i);
  const [label,opts,value]=c.picker;
  return '<label class="reviewSelect">'+E(label)+'<select id="reviewSelect'+i+'" aria-label="'+E(label)+' for '+c.fixedID+'" onchange="markets.choose('+i+',this.value)">'+opts.map(([k,v])=>opt(k,v,k===value)).join('')+'</select></label>'
 };
 function choose(i,id){
  if(here===key){const [d,k]=targets[id];if(k<2)state.metric=k;else state.rate=k}
  else choices[getID()+'-'+i]=id;
  render();$('reviewSelect'+i)?.focus?.({preventScroll:true})
 }
 function countryPage(p){
  views[here]=p.name;
  currentCharts=p.groups.map(([label,ids],i)=>{
   const id=choices[getID()+'-'+i]||ids[0],c=charts[id];
   return {...c,plotSlot:i,ex:c.all,extra:c.extra||[],takeaway:{all:c.reading,ex:c.reading},picker:ids.length>1?[label,ids.map(k=>[k,charts[k].title+' · '+k]),id]:null}
  });
  let links=p.links.map(k=>button(k,k+' · '+(live[k]?.[3]||charts[k].title))).join('');
  if(links)links='<div class="reviewLinks"><strong>Related results</strong>'+links+'</div>';
  return top(p)+'<div class="reviewKicker">'+E(p.n)+' &nbsp; / &nbsp; '+E(p.t)+'</div>'+title(p.title,p.intro)+links
 }
 // The country chart is the single source for both the comparison and the CSV flags.
 const measure=['Industry mismatch','Absolute distance','Births per 100 active businesses','Incumbents per 100 births'];
 const read=[
  'A higher value means new and existing firms concentrate in different industries. Zero means the two industry mixes coincide.',
  'This is the share of new businesses that would have to change industry to match the distribution of existing firms.',
  'Out of 100 active businesses, how many entered this year? A higher share means more entry relative to the business population.',
  'A higher value means there are more existing businesses for every 100 new ones. The numerator excludes births.'
 ];
 function line(n,d,i){
  const c=source(n,d,i),emp=d===0,paired=c.series.includes('Employers'),j=emp?1:0;
  const col=d>9&&i===2?2:j+1;
  const br=c.lineBreaks?.[j]||c.breaks||[];
  const values=new Map();
  for(const row of c.all){
   if(row[col]==null)continue;
   const flags=emp?[row[5]]:paired?[row[3],row[4]]:row.slice(1+c.series.length);
   values.set(row[0],[row[col],...flags])
  }
  return {values,br};
 }
 function drawComparison(i,names,d){
  const chunks=names.map(n=>line(n,d,i)),years=[...new Set(chunks.flatMap(l=>[...l.values.keys()]))].sort((a,b)=>a-b);
  const tags=d?['Break flag','Other source flag']:['Line break'];
  const data=years.map(y=>[y,...chunks.map(c=>c.values.get(y)?.[0]??null),...chunks.flatMap(c=>c.values.get(y)?.slice(1)||tags.map(()=>null))]);
  const within=d>9&&i===2,id=j=>'T'+(7800+4*d+j),unit=i===3?'Per 100':'%';
  const reading=(within?'The within-sector component measures differences between industries in the same broad sector. Together with the broad-sector component it adds up to total mismatch.':read[i])+(d===0?' Here, a business can enter by hiring its first employee.':'');
  const note=(d===0?'Eurostat employer demography, nine sectors. First hires count as births. Employer line breaks are provided, other employer flags are unavailable.':'Eurostat business demography, '+d+' industry groups. Births and incumbents must cover all groups. Source flags are in Data.')+' Gaps and reporting breaks split the lines, including the 2021 change of table.';
  const variants=i<2?[0,1]:d<=9?[3,2]:null;
  return {fixedID:id(i),kind:'line',title:within?'Mismatch within broad sectors':measure[i],series:names.slice(),extra:names.flatMap(n=>tags.map(k=>n+' · '+k)),x:'Year',unit,decimals:2,note,selectedNote:note,overlay:true,
   blockScope:'Eurostat · '+(d?d+' groups, all enterprises':'9 groups, employers'),lineBreaks:chunks.map(x=>x.br),interval:names.map(()=>1),all:data,ex:data,takeaway:{all:reading,ex:reading},
   picker:variants?[i<2?'Distance':'Entry measure',variants.map(v=>[id(v),measure[v]]),id(i)]:null}
 }
 function compare(){
  const d=state.level,eligible=names.filter(n=>ids(n,d));
  let chosen=state.countries.filter(n=>eligible.includes(n));
  if(!chosen.length)chosen=[eligible[0]];
  const items=d>9?[state.metric,2,3]:[state.metric,state.rate];
  views[here]=(d?d+' groups':'Employers · 9 groups')+' · '+chosen.join(', ');
  currentCharts=items.map((i,j)=>({...drawComparison(i,chosen,d),plotSlot:j}));
  const pills=[9,22,46,0].map(v=>'<button type="button" aria-pressed="'+(d===v)+'" onclick="markets.level('+v+')">'+(v?v+' groups':'Employers · 9 groups')+'</button>').join('');
  const checks=names.filter(n=>eu[n]).map(n=>{
   const a=eligible.includes(n),on=chosen.includes(n);
   return '<label><input type="checkbox" value="'+E(n)+'"'+(on?' checked':'')+(!a||(on?chosen.length===1:chosen.length===6)?' disabled':'')+' onchange="markets.toggle(this)">'+E(n)+(a?'':' · unavailable')+'</label>'
  }).join('');
  const scope=chosen.map(n=>{
   const v=line(n,d,0).values,ys=[...v.keys()];
   return anchor(pages[source(n,d,0).route]?source(n,d,0).route:key,n+' · '+ys[0]+'–'+last(ys)+' ('+ys.length+')')
  }).join('');
  const intro=d?'Compare where firms enter and where established firms operate. All businesses count equally. Select more detailed industries to see differences within broad sectors.':'Here a birth includes the first hire by an existing firm. The population covers employers in nine sectors.';
  return top(null)+'<div class="reviewKicker">Eurostat &nbsp; / &nbsp; Business demography</div>'+title('How different are new and existing firms?',intro)+
  '<div class="reviewTabs" role="group" aria-label="Industry detail">'+pills+'</div><details class="reviewPool"><summary>Choose up to six of '+eligible.length+' countries · '+E(chosen.join(', '))+'</summary><div>'+checks+'</div></details>'+
  '<div class="reviewLinks"><strong>Coverage · years observed</strong>'+scope+'</div>'
 }
 render=function(){
  if(!special())return renderOld();
  hidden={};plotRows=[];currentCharts=[];
  const p=page(),h=p?countryPage(p):compare();
  $('screen').innerHTML=h+grid();$('scopeNote').textContent=p?p.n+' · '+p.name+'. Each source uses its own sample. Norway filters do not change these results.':'Eurostat business demography. Lines stop at reporting breaks and unavailable years. Norway filters do not apply.';
  plotFooter();renderCharts()
 };
 return {find,choose,level(d){state.level=d;render()},toggle(el){
  const d=state.level,v=state.countries.filter(n=>ids(n,d));if(!v.length)v.push(names.find(n=>ids(n,d)));
  state.countries=el.checked?[...new Set([...v,el.value])]:v.filter(n=>n!==el.value);
  render();const menu=document.querySelector?.('.reviewPool');if(menu){menu.open=true;menu.querySelector('input[value="'+el.value+'"]')?.focus({preventScroll:true})}
 },line}
})();
show();
