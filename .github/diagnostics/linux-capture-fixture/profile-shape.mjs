export function shape(argv,profile){
 const named=argv.filter(x=>x.startsWith('--user-data-dir'));
 if(!named.length)return 'missing';
 if(named.length===1){
   if(named[0]==='--user-data-dir='+profile)return 'exact';
   if(named[0]==='--user-data-dir')return argv[argv.indexOf(named[0])+1]===profile?'split_exact':'split_other';
   return named[0].startsWith('--user-data-dir=')?'different':'lookalike';
 }
 return named.every(x=>x==='--user-data-dir='+profile)?'duplicated_exact':'multiple_mixed';
}
