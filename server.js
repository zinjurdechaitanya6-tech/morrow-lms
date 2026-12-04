const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 3000;
const root = __dirname;

const courses = [
 {id:'c1',title:'The art of visual storytelling',category:'Design',level:'Beginner',duration:'4h 20m',lessons:18,rating:4.9,students:'2.4k',instructor:'Mina Park',role:'Design Lead at Figma',color:'#dce8d9',accent:'#335443',icon:'✳',image:'photo-1558655146-9f40138edfeb',tags:['design','storytelling','creative','visual'],skills:['visual hierarchy','storytelling','composition'],description:'Learn to shape ideas into clear, memorable visual stories. Build confidence with composition, type, and color.',progress:62},
 {id:'c2',title:'Product thinking for everyone',category:'Product',level:'All levels',duration:'3h 10m',lessons:14,rating:4.8,students:'1.8k',instructor:'Jordan Lee',role:'Director of Product at Linear',color:'#f3e6d2',accent:'#8b5b2e',icon:'◉',image:'photo-1552664730-d307ca884978',tags:['product','strategy','leadership','business'],skills:['product strategy','user research','prioritization'],description:'A practical framework for building products people actually need, from first insight to confident launch.',progress:0},
 {id:'c3',title:'Data, made understandable',category:'Data',level:'Intermediate',duration:'5h 05m',lessons:21,rating:4.9,students:'3.1k',instructor:'Sofia Ramirez',role:'Analytics at Notion',color:'#e4def2',accent:'#5e4c85',icon:'⌁',image:'photo-1551288049-bebda4e38f71',tags:['data','analytics','visualization','business'],skills:['data analysis','data storytelling','dashboards'],description:'Turn messy data into useful decisions. Get hands-on with analysis, dashboards, and the stories behind the numbers.',progress:0},
 {id:'c4',title:'Write with clarity & confidence',category:'Writing',level:'Beginner',duration:'2h 45m',lessons:12,rating:4.7,students:'986',instructor:'Theo Brooks',role:'Editor & author',color:'#f4dcd5',accent:'#985440',icon:'✎',image:'photo-1455390582262-044cdead277a',tags:['writing','communication','creative'],skills:['clear writing','editing','communication'],description:'Make every sentence earn its place. Find your voice, edit with intention, and write for the people reading.',progress:0},
 {id:'c5',title:'Build your first AI workflow',category:'Technology',level:'All levels',duration:'3h 30m',lessons:16,rating:4.8,students:'4.2k',instructor:'Amara Okafor',role:'AI Educator',color:'#d8e9eb',accent:'#32636b',icon:'⌘',image:'photo-1677442136019-21780ecad995',tags:['technology','ai','automation','productivity'],skills:['AI fluency','workflow design','automation'],description:'Put AI to work on the tasks that matter. Design useful prompts and workflows that save time without losing your judgment.',progress:0},
 {id:'c6',title:'Design systems, from scratch',category:'Design',level:'Intermediate',duration:'6h 15m',lessons:24,rating:4.9,students:'1.2k',instructor:'Mina Park',role:'Design Lead at Figma',color:'#e9e5d9',accent:'#736544',icon:'▦',image:'photo-1559028006-448665bd7c7f',tags:['design','product','systems','creative'],skills:['design systems','components','accessibility'],description:'Create a design system your team will love using. Learn foundations, tokens, components, and how to scale.',progress:0},
 {id:'c7',title:'Research that moves people',category:'Product',level:'Intermediate',duration:'4h 00m',lessons:17,rating:4.8,students:'1.1k',instructor:'Alex Chen',role:'Researcher at Airbnb',color:'#e8e2d9',accent:'#87694f',icon:'⌕',image:'photo-1521737711867-e3b97375f902',tags:['research','product','design','strategy'],skills:['user research','interviewing','synthesis'],description:'Ask better questions, listen for what is unsaid, and turn research into a shared source of momentum.',progress:0},
 {id:'c8',title:'The thoughtful presentation',category:'Writing',level:'Beginner',duration:'2h 15m',lessons:10,rating:4.7,students:'754',instructor:'Theo Brooks',role:'Editor & author',color:'#e4e7d9',accent:'#536047',icon:'▤',image:'photo-1475721027785-f74eccf877e2',tags:['communication','writing','leadership'],skills:['presenting','communication','storytelling'],description:'From a blank page to a room full of nodding heads. Build presentations people can follow, feel, and remember.',progress:0}
];
const profiles = [
 {id:'u1',interests:['design','product','creative'],skills:['visual hierarchy','composition','user research'],enrolled:['c1'],watched:['c1','c7']},
 {id:'u2',interests:['data','technology','business'],skills:['data analysis','automation'],enrolled:['c3','c5'],watched:['c3']},
 {id:'u3',interests:['design','writing','communication'],skills:['storytelling','clear writing'],enrolled:['c4','c8'],watched:['c1','c4']},
 {id:'u4',interests:['product','technology','strategy'],skills:['prioritization','workflow design'],enrolled:['c2','c5'],watched:['c2','c7']},
 {id:'u5',interests:['design','data','product'],skills:['dashboards','user research'],enrolled:['c6','c3'],watched:['c6','c3']}
];
const dbFile=path.join(root,'data.json');
let storedUsers;
try{storedUsers=JSON.parse(fs.readFileSync(dbFile,'utf8'))}catch{}
const users = new Map(Object.entries(storedUsers||{demo:{id:'demo',interests:['design','product','creative'],skills:['visual hierarchy','composition','user research'],enrolled:['c1'],watched:['c1','c7'],completed:[]}}));
function persist(){fs.writeFileSync(dbFile,JSON.stringify(Object.fromEntries(users),null,2))}
function getUser(id='demo'){return users.get(id)||users.get('demo')}
function scoreCourses(user){
 const enrolled=new Set(user.enrolled||[]), watched=new Set(user.watched||[]), interests=new Set(user.interests||[]), skills=new Set(user.skills||[]);
 const peers=profiles.map(p=>({...p,sim:p.interests.filter(x=>interests.has(x)).length/Math.max(1,new Set([...p.interests,...interests]).size)})).sort((a,b)=>b.sim-a.sim).slice(0,3);
 return courses.map(c=>{
  if(enrolled.has(c.id))return {...c,score:-1,reason:'In your learning library'};
  const content=c.tags.filter(t=>interests.has(t)).length/Math.max(1,c.tags.length);
  const peer=peers.reduce((sum,p)=>sum+(p.sim*(p.enrolled.includes(c.id)?1:0)+p.sim*(p.watched.includes(c.id)?.35:0)),0)/Math.max(1,peers.reduce((s,p)=>s+p.sim,0));
  const gap=c.skills.filter(s=>!skills.has(s)).length/Math.max(1,c.skills.length);
  const score=.48*content+.30*peer+.22*gap;
  const reason=watched.size&&c.tags.some(t=>courses.find(x=>watched.has(x.id))?.tags.includes(t))?'Because you watched '+courses.find(x=>watched.has(x.id))?.title:gap>.65?'Build a skill you haven’t explored yet':content>.2?'Picked for your interest in '+c.category:'Popular with learners like you';
  return {...c,score,reason};
 }).sort((a,b)=>b.score-a.score);
}
function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(data));}
const server=http.createServer((req,res)=>{
 if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type'});return res.end()}
 const url=new URL(req.url,'http://localhost');
 if(url.pathname.startsWith('/api/')){
  const user=getUser(url.searchParams.get('user')||'demo');
  if(url.pathname==='/api/courses')return json(res,{courses,user:{id:user.id,enrolled:user.enrolled,watched:user.watched,skills:user.skills}});
  if(url.pathname==='/api/recommendations')return json(res,{recommendations:scoreCourses(user),method:'hybrid',weights:{content:.48,collaborative:.30,skillGap:.22}});
  if(url.pathname==='/api/enroll'&&req.method==='POST')return body(req,res,b=>{const c=courses.find(x=>x.id===b.courseId);if(!c)return json(res,{error:'Course not found'},404);if(!user.enrolled.includes(c.id))user.enrolled.push(c.id);persist();return json(res,{ok:true,enrolled:user.enrolled})});
  if(url.pathname==='/api/activity'&&req.method==='POST')return body(req,res,b=>{if(b.type==='watch'&&!user.watched.includes(b.courseId))user.watched.push(b.courseId);if(b.type==='complete'&&!user.completed.includes(b.courseId))user.completed.push(b.courseId);if(b.type==='skill'&&b.skill&&!user.skills.includes(b.skill))user.skills.push(b.skill);persist();return json(res,{ok:true})});
  return json(res,{error:'Not found'},404);
 }
 let file=url.pathname==='/'?'index.html':url.pathname.slice(1);const full=path.join(root,file);if(!full.startsWith(root)){res.writeHead(403);return res.end()}
 fs.readFile(full,(e,d)=>{if(e){res.writeHead(404);return res.end('Not found')}const type=file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html';res.writeHead(200,{'Content-Type':type});res.end(d)});
});
function body(req,res,cb){let data='';req.on('data',c=>data+=c);req.on('end',()=>{try{cb(JSON.parse(data||'{}'))}catch{return json(res,{error:'Invalid JSON'},400)}})}
server.listen(PORT,'127.0.0.1',()=>console.log(`Morrow learning platform running at http://localhost:${PORT}`));
