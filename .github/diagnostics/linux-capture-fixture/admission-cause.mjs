const labels=new Set(['ERR_ASSERTION','EACCES','EPERM','ENOENT','ELOOP','ENOTDIR','EINVAL']);
const modules=['archive','collect','lineage','identity'];
export function receipt(error){
 const code=labels.has(error?.code)?error.code:'OTHER';
 const frames=typeof error?.stack==='string'?error.stack.split('\n').slice(1,18):[];
 for(const line of frames){
  const m=/\/(archive|collect|lineage|identity)\.mjs:([0-9]{1,4}):[0-9]{1,4}\)?$/.exec(line.trim());
  if(m&&modules.includes(m[1])&&Number(m[2])>0)return code+' '+m[1]+':'+String(Number(m[2]));
 }
 return code+' unknown';
}
