// Deterministic offline demo responses. No model, microphone stream, account or
// supplier data is requested by review builds.
export function veePreviewAnswer(text:string):string{
 const q=text.toLowerCase();
 if(/(book|demo|contact|email|request|supplier.*join)/.test(q)) return 'Review simulation: you can inspect the supplier demo and beta pages. This preview cannot accept real enquiries or send email.';
 if(/(agent|free|browse|directory)/.test(q)) return 'Travel agents can browse fictional supplier demos for free. Open the supplier directory to try an example.';
 return 'Review simulation: TravelIQ helps agents find supplier-approved trade answers. Real supplier AI and enquiry delivery are not enabled in this review.';
}
export function fictionalPreviewAnswer(text:string,knowledge:string):string{
 const q=text.toLowerCase();
 const groups=['baggage','commission','cabin','fare','route','group','transfer','cancellation','check-in'];
 const match=groups.find(k=>q.includes(k));
 if(match){ const line=knowledge.split('\n').find(l=>l.length>30&&l.toLowerCase().includes(match));if(line)return 'Fictional demo excerpt: '+line.slice(0,400);}
 return 'Fictional review simulation: I do not have an approved answer to that specific question. Please check the supplier’s official trade information.';
}
export function speakLocalPreview(text:string):boolean{
 if(typeof speechSynthesis==='undefined')return false;
 const voice=speechSynthesis.getVoices().find(v=>v.localService&&v.lang.startsWith('en'));
 if(!voice)return false;
 speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.voice=voice;speechSynthesis.speak(utterance);return true;
}
