// One rollback-only transaction for one missing literal empty Uninstall
// child. No ordinary access while enlisted, no commit/delete/set/UUID child.
#include "Entry.h"
#include <ktmw32.h>
namespace named_uninstall_fixture {
struct PrivateRollback {
 Admission& a;OrdinaryChain& ordinary;
 HANDLE tx=nullptr;GUID uow{};
 HKEY parent=nullptr,absenceObserved=nullptr,created=nullptr,reader=nullptr;
 bool started=false;
 explicit PrivateRollback(Admission&owner,OrdinaryChain&chain):a(owner),ordinary(chain){}
 bool unique(const HKEY&h)const{
  if(!a.distinctRegistry(h)||h==tx)return false;
  for(auto k:ordinary.keys)if(h==k)return false;
  if(h==ordinary.observed)return false;
  const HKEY*const all[]={&parent,&absenceObserved,&created,&reader};
  for(auto k:all)if(k!=&h&&*k==h)return false;
  return true;
 }
 bool outcome(DWORD expected){
  DWORD result=0;GUID now{};
  return a.live()&&valid(tx)&&GetTransactionId(tx,&now)&&std::memcmp(&now,&uow,sizeof(now))==0&&
   GetTransactionInformation(tx,&result,nullptr,nullptr,nullptr,0,nullptr)&&result==expected&&a.live();
 }
 bool newTx(){
  if(started||tx||!a.live()||!a.noThread())return false;started=true;
  const auto now=GetTickCount64();if(now>=a.deadline||a.deadline-now>15000)return false;
  tx=CreateTransaction(nullptr,nullptr,TRANSACTION_DO_NOT_PROMOTE,0,0,static_cast<DWORD>(a.deadline-now),nullptr);
  if(!valid(tx)||!a.distinct(tx)||!GetTransactionId(tx,&uow))return false;
  for(auto k:ordinary.keys)if(tx==k)return false;
  const GUID zero{};return std::memcmp(&uow,&zero,sizeof(uow))!=0&&outcome(TransactionOutcomeUndetermined);
 }
 bool closeKey(HKEY& h){
  if(!h)return true;
  if(!unique(h)||RegCloseKey(h)!=ERROR_SUCCESS)return false;h=nullptr;return true;
 }
 bool named(HKEY h,obs::RegistryNameSlot slot){
  return a.live()&&obs::observe_fixed_held_registry_name(h,{slot,a.sid,{},{}})==obs::RegistryNameObservation::matched&&
   outcome(TransactionOutcomeUndetermined);
 }
 bool empty(HKEY h){
  if(!a.live())return false;
  DWORD subkeys=0,values=0;FILETIME before{},after{};
  if(RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&subkeys,nullptr,nullptr,&values,nullptr,nullptr,nullptr,&before)!=ERROR_SUCCESS||subkeys||values)return false;
  DWORD type=0,size=0;
  if(RegQueryValueExW(h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)!=ERROR_FILE_NOT_FOUND)return false;
  std::array<wchar_t,2> name{};DWORD count=static_cast<DWORD>(name.size());
  if(RegEnumKeyExW(h,0,name.data(),&count,nullptr,nullptr,nullptr,nullptr)!=ERROR_NO_MORE_ITEMS)return false;
  count=static_cast<DWORD>(name.size());
  if(RegEnumValueW(h,0,name.data(),&count,nullptr,nullptr,nullptr,nullptr)!=ERROR_NO_MORE_ITEMS)return false;
  return RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&subkeys,nullptr,nullptr,&values,nullptr,nullptr,nullptr,&after)==ERROR_SUCCESS&&
   !subkeys&&!values&&CompareFileTime(&before,&after)==0&&outcome(TransactionOutcomeUndetermined);
 }
 // Every retained HKEY must be exact unique and actual normal close before
 // explicit known rollback. A failure never uses generic delete/force, no
 // second transaction, no commit. Unknown custody parks, not a false pass.
 bool rollback(){
  if(!a.noThread()||!closeKey(reader)||!closeKey(created)||!closeKey(absenceObserved)||!closeKey(parent)||
     !outcome(TransactionOutcomeUndetermined)||!a.noThread()||!a.live())return false;
  if(!RollbackTransaction(tx)||!outcome(TransactionOutcomeAborted)||!CloseHandle(tx))return false;
  tx=nullptr;return a.live();
 }
 enum class Result { proved,closed_refused,uncertain };
 Result run(){
  if(!newTx())return Result::uncertain;
  bool positive=false;
  // One existing held nonpredefined parent, empty relative reopen, zero
  // reserved options. No concurrent ordinary name query after enlistment.
  const LSTATUS p=RegOpenKeyTransactedW(ordinary.parent(),L"",0,ReadKey|KEY_CREATE_SUB_KEY,&parent,tx,nullptr);
  if((p==ERROR_SUCCESS&&!unique(parent))||(p!=ERROR_SUCCESS&&parent))return Result::uncertain;
  if(p==ERROR_SUCCESS&&unique(parent)&&named(parent,obs::RegistryNameSlot::current_version)){
   const LSTATUS missing=RegOpenKeyTransactedW(parent,L"Uninstall",0,ReadKey,&absenceObserved,tx,nullptr);
   if((missing==ERROR_SUCCESS&&!unique(absenceObserved))||(missing!=ERROR_SUCCESS&&absenceObserved))return Result::uncertain;
   if(missing==ERROR_FILE_NOT_FOUND&&!absenceObserved&&outcome(TransactionOutcomeUndetermined)&&a.noThread()&&a.live()){
    DWORD disposition=0;
    // Only actual temporary effect, one direct child, no recursive path,
    // no product UUID or values, no shared parent deletion or commit.
    const LSTATUS effect=RegCreateKeyTransactedW(parent,L"Uninstall",0,nullptr,REG_OPTION_NON_VOLATILE,
       ReadKey,nullptr,&created,&disposition,tx,nullptr);
    if((effect==ERROR_SUCCESS&&!unique(created))||(effect!=ERROR_SUCCESS&&created))return Result::uncertain;
    if(effect==ERROR_SUCCESS&&unique(created)&&disposition==REG_CREATED_NEW_KEY&&
       named(created,obs::RegistryNameSlot::uninstall_parent)&&empty(created)){
     const LSTATUS r=RegOpenKeyTransactedW(created,L"",0,ReadKey,&reader,tx,nullptr);
     if((r==ERROR_SUCCESS&&!unique(reader))||(r!=ERROR_SUCCESS&&reader))return Result::uncertain;
     positive=r==ERROR_SUCCESS&&unique(reader)&&named(reader,obs::RegistryNameSlot::uninstall_parent)&&
       empty(reader)&&named(created,obs::RegistryNameSlot::uninstall_parent)&&empty(created)&&outcome(TransactionOutcomeUndetermined);
    }
   }
  }
  if(!rollback())return Result::uncertain;
  // Now and only now ordinary CurrentVersion name and actual child absence.
  const auto after=ordinary.absence();
  if(after==OrdinaryChain::Absence::unknown)return Result::uncertain;
  return positive&&after==OrdinaryChain::Absence::absent?Result::proved:Result::closed_refused;
 }
};
}
int wmain(int argc,wchar_t**argv){
 using namespace named_uninstall_fixture;
 Admission a;
 OrdinaryChain ordinary(a);
 PrivateRollback rollback(a,ordinary);
 try{
  if(!a.admit(argc,argv,L"named-rollback.exe",L"rollback",L"rollback"))park();
  if(!ordinary.open(true))park();
  const auto before=ordinary.absence();
  if(before==OrdinaryChain::Absence::unknown)park();
  if(before==OrdinaryChain::Absence::present){if(!ordinary.close())park();return a.reply("rollback-present",1);}
  const auto result=rollback.run();
  if(result==PrivateRollback::Result::uncertain||!ordinary.close())park();
  return result==PrivateRollback::Result::proved?a.reply("rollback-named-empty-absent",0):a.reply("rollback-refused",1);
 }catch(...){park();}
}
