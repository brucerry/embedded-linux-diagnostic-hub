// Independent ordinary fixed selected absence observer, no transaction or
// mutation API. Exact direct child role before/after, not simultaneous
// ordinary observation while the private KTM transaction is active.
#include "Entry.h"
int wmain(int argc,wchar_t**argv){
 using namespace named_uninstall_fixture;
 Admission a;
 OrdinaryChain chain(a);
 try{
  if(!a.admit(argc,argv,L"named-witness.exe",L"before",L"after"))park();
  if(!chain.open(false))park();
  const auto observed=chain.absence();
  if(observed==OrdinaryChain::Absence::unknown||!chain.close())park();
  if(observed==OrdinaryChain::Absence::present)
   return a.reply(a.mode==L"before"?"before-present":"after-present",1);
  return a.reply(a.mode==L"before"?"before-named-absent":"after-named-absent",0);
 }catch(...){park();}
}
