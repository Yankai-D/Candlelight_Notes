// Same fixture model and decoding settings for every loopback-only comparison.
export const localConfig={apiKey:'local',model:'qwen3:8b',baseUrl:'http://127.0.0.1:18472/v1'};
export async function localCompletion(body,signal){
  // llama.cpp rejects large finite repeats. Preserve them in the prompt and
  // in the actual validator, relaxing only the optional decoder grammar.
  const schema=JSON.parse(body.messages[0].content.split('\n').at(-1),
    (key,value)=>key==='maxLength'||(key==='maxItems'&&value>32)?undefined:value);
  const response=await fetch(localConfig.baseUrl+'/chat/completions',{method:'POST',signal,redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...body,temperature:0,seed:17,response_format:{type:'json_schema',json_schema:{name:'atlas',strict:true,schema}}})});
  if(!response.ok)console.warn((await response.clone().text()).slice(0,300));
  return response;
}
