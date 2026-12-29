import { chapters, DURATION } from './src/scene/timeline.ts';
const domain='rag.prashansa.com.np';
const repo='https://github.com/Prasha0x0/'+domain;
const details=[
 ['relief','A question above the relief','The red light is the question. A gold thread leads to where the closest passage belongs. Other lamps mark passages at their places or in the topic register.'],
 ['question','From place to meaning','The question moves away from the relief. Its words can differ from those in the English passages.'],
 ['meaning','Near in meaning. Far across Nepal.','Three passages rise around the red question. Follow each thread to the relief or the topic register.'],
 ['source','Follow the closest light.','The winning fact returns to its place and opens with a source.'],
 ['return','Back across Nepal','The other lamps settle. Try the question in the lab and move between place and meaning yourself.']
];
export default {
 name:'Ask Nepal',slug:'rag',domain,worker:domain.replaceAll('.','-'),repo,
 author:'Prashansa Tuladhar',licence:'MIT',
 description:'Ask a question in Nepali or English and follow sourced candidate passages across a relief of Nepal.',
 links:{portfolio:'https://prashansa.com.np',collection:'https://wia.prashansa.com.np',repo,colab:'https://colab.research.google.com/github/Prasha0x0/'+domain+'/blob/main/notebooks/rag.ipynb',data:'/facts/'},
 palette:{light:{paper:'#f7f2e6',ink:'#1b2233',muted:'#515666',line:'#989184'},dark:{paper:'#131c30',ink:'#fcf0d8',muted:'#b9bfd0',line:'#777e8c'}},
 accent:{light:'#854021',dark:'#ffcc87'},classes:['#ffcd84','#cd5852'],
 fonts:{display:'Newsreader, Georgia, serif',body:'Manrope, system-ui, sans-serif'},
 pages:{story:true,lab:true,facts:true,paper:true,about:true},
 film:{questionLabels:{'nepali-028':'Thorong La · Nepali','reworded-043':'Gorkha earthquake · English','reworded-015':'Karnali River · English'},questionGlosses:{'nepali-028':'How high is Thorong La pass?'},duration:DURATION,chapters:chapters.map((c,i)=>({id:details[i][0],start:c.start,label:c.name,title:details[i][1],detail:details[i][2],reading:''})),poster:{wide:13.4,tall:13.4,og:13.4,card:13.4},loop:{start:13.4,peak:19.3,length:7}}
};
export const routes=['/','/lab/','/facts/','/paper/','/about/'];
