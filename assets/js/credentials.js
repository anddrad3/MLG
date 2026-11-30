/* Shared password policy. Existing passwords continue to work at sign-in. */
(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.MLGCredentials=api;})(globalThis,()=>{
 function inspect(value){const s=String(value),lower=s.toLowerCase();let sequence=false;for(let i=0;i<lower.length-2;i++){const part=lower.slice(i,i+3);for(const alphabet of ['abcdefghijklmnopqrstuvwxyz','0123456789','zyxwvutsrqponmlkjihgfedcba','9876543210'])if(alphabet.includes(part))sequence=true;}const valid=s.length>=8&&s.length<=128&&/[a-z]/.test(s)&&/[A-Z]/.test(s)&&/\d/.test(s)&&/[^A-Za-z0-9\s]/.test(s)&&!sequence;return {valid,score:valid?(s.length>=12?3:2):1,label:valid?(s.length>=12?'Forte':'Média'):'Fraca',message:'Use 8 ou mais caracteres, maiúsculas, minúsculas, números e símbolos. Evite sequências de 3 letras ou números, como abc ou 123.'};}
 function suggest(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?';let s;do{s=Array.from(crypto.getRandomValues(new Uint32Array(18)),n=>chars[n%chars.length]).join('');}while(!inspect(s).valid);return s;}
 return {inspect,suggest};
});
