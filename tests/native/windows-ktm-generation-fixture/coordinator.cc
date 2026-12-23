// Core-only, unregistered disposable fixture draft. No wmain/exported launch path.
// Never link to production. No runtime caller exists yet.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <ktmw32.h>
#include <array>
#include <atomic>
#include <thread>
#include <chrono>
#include <string>
#include <algorithm>
#include <cstring>
namespace hub_ktm_fixture {
using Text=std::wstring;
using Clock=std::chrono::steady_clock;
constexpr REGSAM view=KEY_WOW64_64KEY;
constexpr REGSAM scanAccess=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|view;
constexpr REGSAM leafWrite=scanAccess|KEY_SET_VALUE;
constexpr REGSAM branchCreate=scanAccess|KEY_CREATE_SUB_KEY;
struct Key {
 HKEY h=nullptr;
 Key()=default; Key(const Key&)=delete; Key& operator=(const Key&)=delete;
 // No destructor that silently releases uncertain state. Normal explicit closure only.
 bool close(){if(!h)return true; if(RegCloseKey(h)!=ERROR_SUCCESS)return false;h=nullptr;return true;}
};
struct Tx {
 HANDLE h=nullptr;GUID uow{};
 bool liveHandle()const{return h&&h!=INVALID_HANDLE_VALUE;}
 Tx()=default; Tx(const Tx&)=delete; Tx& operator=(const Tx&)=delete;
 bool begin(){h=CreateTransaction(nullptr,nullptr,TRANSACTION_DO_NOT_PROMOTE,0,0,12000,nullptr);
  const GUID zero{};return liveHandle()&&GetTransactionId(h,&uow)!=0&&std::memcmp(&uow,&zero,sizeof(GUID))!=0;}
 bool outcome(DWORD& o){return h&&h!=INVALID_HANDLE_VALUE&&GetTransactionInformation(h,&o,nullptr,nullptr,nullptr,0,nullptr)!=0;}
 bool close(){if(!h||h==INVALID_HANDLE_VALUE)return false;if(!CloseHandle(h))return false;h=nullptr;return true;}
};
enum class End { unused, committed, conflict_aborted, stale_aborted, rejected, uncertain };
enum class Site { ancestor,head_open,head_read,head_write,effect,receipt,commit };
struct Result {End end=End::unused;bool compared=false;bool issued=false;Site site=Site::ancestor;};
struct Rows {
 std::array<const wchar_t*,5> names{};
 std::array<Text,5> values{};
};
struct Schema {Text nonce,install,seed,a,b;};
bool hex32(const Text&s){return s.size()==32&&std::all_of(s.begin(),s.end(),[](wchar_t c){return (c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f');});}
bool schema(const Schema&s){
 std::array<Text,5>x{s.nonce,s.install,s.seed,s.a,s.b};
 if(!std::all_of(x.begin(),x.end(),hex32))return false;
 auto sorted=x;std::sort(sorted.begin(),sorted.end());return std::adjacent_find(sorted.begin(),sorted.end())==sorted.end();
}
Text rootName(const Schema&s){return L"HubKtmGenerationFixtureV1-"+s.nonce;}
Rows row(const Schema&s,const Text&generation,const Text&op,const Text&effect,const Text&prior){
 return {{L"Install",L"Generation",L"Operation",L"Effect",L"Predecessor"},{s.install,generation,op,effect,prior}};
}
enum class Read { exact, stale, conflict, error };
bool conflict(LSTATUS c){return c==ERROR_TRANSACTIONAL_CONFLICT;}
bool ordinary(HKEY h){DWORD t=0,z=0;return RegQueryValueExW(h,L"SymbolicLinkValue",nullptr,&t,nullptr,&z)==ERROR_FILE_NOT_FOUND;}
bool emptyWithChildren(HKEY h,DWORD n){
 DWORD c=0,v=0;return ordinary(h)&&RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&c,nullptr,nullptr,&v,nullptr,nullptr,nullptr,nullptr)==ERROR_SUCCESS&&c==n&&v==0;
}
// Fixed five REG_SZ fields only. All names and exact UTF-16 terminator checked.
Read rows(HKEY h,const Rows&w){
 DWORD sk=0,vc=0,mn=0,md=0;FILETIME t0{},t1{};
 LSTATUS code=RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&sk,nullptr,nullptr,&vc,&mn,&md,nullptr,&t0);
 if(conflict(code))return Read::conflict;if(code!=ERROR_SUCCESS)return Read::error;
 if(sk||vc!=5||mn>64||md>256)return Read::stale;
 std::array<bool,5>seen{};
 for(DWORD k=0;k<vc;++k){
  std::array<wchar_t,65>n{};std::array<wchar_t,128>v{};DWORD nc=static_cast<DWORD>(n.size()),sz=static_cast<DWORD>(v.size()*sizeof(wchar_t)),ty=0;
  code=RegEnumValueW(h,k,n.data(),&nc,nullptr,&ty,reinterpret_cast<BYTE*>(v.data()),&sz);
  if(conflict(code))return Read::conflict;if(code!=ERROR_SUCCESS)return Read::error;
  if(nc>=n.size()||ty!=REG_SZ||sz<sizeof(wchar_t)||sz>v.size()*sizeof(wchar_t)||sz%sizeof(wchar_t))return Read::stale;
  const size_t len=sz/sizeof(wchar_t);
  if(v[len-1]||std::find(v.begin(),v.begin()+len-1,L'\0')!=v.begin()+len-1)return Read::stale;
  size_t i=0;for(;i<5;++i)if(Text(n.data(),nc)==w.names[i])break;
  if(i==5||seen[i]||Text(v.data(),len-1)!=w.values[i])return Read::stale;
  seen[i]=true;
 }
 DWORD afterC=0,afterV=0;
 code=RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&afterC,nullptr,nullptr,&afterV,nullptr,nullptr,nullptr,nullptr,&t1);
 if(conflict(code))return Read::conflict;
 return code==ERROR_SUCCESS&&afterC==0&&afterV==5&&CompareFileTime(&t0,&t1)==0&&
  std::all_of(seen.begin(),seen.end(),[](bool b){return b;})?Read::exact:Read::error;
}
LSTATUS write(HKEY h,const Rows&w){
 for(size_t i=0;i<5;++i){
  const Text&v=w.values[i];
  if(v.size()>127)return ERROR_INVALID_DATA;
  LSTATUS r=RegSetValueExW(h,w.names[i],0,REG_SZ,reinterpret_cast<const BYTE*>(v.c_str()),static_cast<DWORD>((v.size()+1)*sizeof(wchar_t)));
  if(r!=ERROR_SUCCESS)return r;
 }return ERROR_SUCCESS;
}
LSTATUS reopenTx(HKEY parent,REGSAM exactAccess,Tx&tx,Key&k){
 LSTATUS r=RegOpenKeyTransactedW(parent,L"",0,exactAccess,&k.h,tx.h,nullptr);
 if(k.h==parent){k.h=nullptr;return ERROR_INVALID_HANDLE;}
 return r==ERROR_SUCCESS&&!k.h?ERROR_INVALID_HANDLE:r;
}
LSTATUS fresh(HKEY parent,const wchar_t* name,REGSAM exactAccess,Tx&tx,Key&k){
 DWORD disp=0;LSTATUS r=RegCreateKeyTransactedW(parent,name,0,nullptr,REG_OPTION_NON_VOLATILE,exactAccess,nullptr,&k.h,&disp,tx.h,nullptr);
 if(k.h==parent){k.h=nullptr;return ERROR_INVALID_HANDLE;}
 return r==ERROR_SUCCESS&&(!k.h||disp!=REG_CREATED_NEW_KEY)?ERROR_ALREADY_EXISTS:r;
}
bool closeAll(std::array<Key*,8> keys){
 bool ok=true;for(Key* k:keys)if(k&&!k->close())ok=false;return ok;
}
bool finishAbort(Tx&tx){
 DWORD o=0;if(!tx.outcome(o))return false;
 if(o==TransactionOutcomeUndetermined){
  if(!RollbackTransaction(tx.h)||!tx.outcome(o))return false;
 }
 return o==TransactionOutcomeAborted&&tx.close();
}
// Every worker owns its own distinct transaction. A returned uncertainty retains
// handles in worker resources; integration must park, not erase resources or account.
struct Worker {
 Tx tx;Key root,scope,head,receipts,effect,ownReceipt,seedReceipt;
 Result result{};
 bool closed(){return closeAll({&seedReceipt,&ownReceipt,&effect,&receipts,&head,&scope,&root,nullptr});}
 void fail(Read reason){
  if(!closed()||!finishAbort(tx)){result.end=End::uncertain;return;}
  result.end=reason==Read::conflict?End::conflict_aborted:reason==Read::stale?End::stale_aborted:End::rejected;
 }
 void failStatus(LSTATUS rc){fail(conflict(rc)?Read::conflict:Read::error);}
};
// Exact ordinary nofollow handles acquired once before pair, held until BOTH
// transaction outcomes/worker closes. No ordinary query/use during either tx.
// RegOpenKeyTransactedW empty relative on real nonpredefined ordinary handle
// acquires a new handle to that same key, not a newly resolved named child.
struct Anchors {
 Key root,scope,head,receipts,effect,seedReceipt;
 bool admitted=false;Schema bound{};
 bool admittedFor(const Schema&s)const{return admitted&&bound.nonce==s.nonce&&bound.install==s.install&&bound.seed==s.seed&&bound.a==s.a&&bound.b==s.b;}
 static bool nofollow(HKEY parent,const Text&name,REGSAM exactAccess,Key&k){
  if(k.h||!parent)return false;
  const auto rc=RegOpenKeyExW(parent,name.c_str(),REG_OPTION_OPEN_LINK,exactAccess,&k.h);
  if(k.h==parent){k.h=nullptr;return false;}
  return rc==ERROR_SUCCESS&&k.h&&ordinary(k.h);
 }
 bool open(HKEY software,const Schema&s){
  if(admitted||root.h||scope.h||head.h||receipts.h||effect.h||seedReceipt.h||!schema(s)||!software||!ordinary(software))return false;
  const auto initial=row(s,L"1",s.seed,L"seed",L"none");
  admitted=nofollow(software,rootName(s),scanAccess,root)&&
   nofollow(root.h,L"Scope",scanAccess,scope)&&nofollow(scope.h,L"Head",leafWrite,head)&&
   nofollow(scope.h,L"Receipts",branchCreate,receipts)&&nofollow(scope.h,L"Effect",leafWrite,effect)&&
   nofollow(receipts.h,s.seed,scanAccess,seedReceipt)&&
   emptyWithChildren(root.h,1)&&emptyWithChildren(scope.h,3)&&emptyWithChildren(receipts.h,1)&&
   rows(head.h,initial)==Read::exact&&rows(effect.h,initial)==Read::exact&&rows(seedReceipt.h,initial)==Read::exact;
  if(admitted)bound=s;
  return admitted;
 }
 // Only after BOTH workers are joined and their outcomes/closure known. On
 // uncertainty retain handles and enclosing process under external custody.
 bool close(){admitted=false;return closeAll({&seedReceipt,&effect,&receipts,&head,&scope,&root,nullptr,nullptr});}
};

struct Rendezvous {
 std::atomic<unsigned> ready{0}, entering{0};
 std::atomic<bool> stop{false};
 Clock::time_point deadline;
 bool arrive(std::atomic<unsigned>&n){
  n.fetch_add(1,std::memory_order_acq_rel);
  while(n.load(std::memory_order_acquire)!=2){
   if(stop.load(std::memory_order_acquire)||Clock::now()>=deadline){stop.store(true,std::memory_order_release);return false;}
   std::this_thread::yield();
  }
  return !stop.load(std::memory_order_acquire)&&Clock::now()<deadline;
 }
};
void contender(Worker&w,const Worker&otherWorker,Rendezvous&gate,const Anchors&fixture,const Schema&s,bool a){
 const Text&op=a?s.a:s.b; const Text effect=a?L"A":L"B";
 const auto seed=row(s,L"1",s.seed,L"seed",L"none"), wanted=row(s,L"2",op,effect,s.seed);
 if(!w.tx.begin()){gate.stop.store(true);if(w.tx.liveHandle())w.fail(Read::error);else w.result.end=End::rejected;return;}
 DWORD outcome=0;
 if(!w.tx.outcome(outcome)||outcome!=TransactionOutcomeUndetermined){gate.stop.store(true);w.fail(Read::error);return;}
 if(!gate.arrive(gate.ready)){w.fail(Read::error);return;}
 // UOW recorded before release/acquire barrier by each thread; distinct real KTM transactions.
 if(std::memcmp(&w.tx.uow,&otherWorker.tx.uow,sizeof(GUID))==0){gate.stop.store(true);w.fail(Read::error);return;}
 if(!gate.arrive(gate.entering)){w.fail(Read::error);return;}
 w.result.issued=true;
 LSTATUS rc=reopenTx(fixture.root.h,scanAccess,w.tx,w.root);
 if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 rc=reopenTx(fixture.scope.h,scanAccess,w.tx,w.scope);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 w.result.site=Site::head_open;rc=reopenTx(fixture.head.h,leafWrite,w.tx,w.head);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 w.result.site=Site::receipt;rc=reopenTx(fixture.receipts.h,branchCreate,w.tx,w.receipts);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 w.result.site=Site::effect;rc=reopenTx(fixture.effect.h,leafWrite,w.tx,w.effect);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 // A mismatch is a stale-candidate only if exact alternate head/effect plus
 // receipt count. Independent post witness MUST prove alternate immutable receipt.
 // Do not resolve the newly-created receipt by transacted name (could follow a link).
 w.result.site=Site::head_read;Read r=rows(w.head.h,seed);
 if(r==Read::conflict||r==Read::error){w.fail(r);return;}
 const bool stale=r==Read::stale;
 const Text&other=a?s.b:s.a;
 const auto otherExpected=row(s,L"2",other,a?L"B":L"A",s.seed);
 if(stale){
  w.result.site=Site::head_read;r=rows(w.head.h,otherExpected);if(r!=Read::exact){w.fail(r==Read::conflict?r:Read::error);return;}
 }
 w.result.site=Site::effect;r=rows(w.effect.h,stale?otherExpected:seed);if(r!=Read::exact){w.fail(r==Read::conflict?r:Read::error);return;}
 w.result.site=Site::receipt;rc=reopenTx(fixture.seedReceipt.h,scanAccess,w.tx,w.seedReceipt);
 if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 w.result.site=Site::receipt;r=rows(w.seedReceipt.h,seed);if(r!=Read::exact){w.fail(r==Read::conflict?r:Read::error);return;}
 if(!emptyWithChildren(w.root.h,1)||!emptyWithChildren(w.scope.h,3)||!emptyWithChildren(w.receipts.h,stale?2:1)){w.fail(Read::error);return;}
 if(stale){w.fail(Read::stale);return;}
 w.result.compared=true;
 if(Clock::now()>=gate.deadline){w.fail(Read::error);return;}
 w.result.site=Site::receipt;rc=fresh(w.receipts.h,op.c_str(),leafWrite,w.tx,w.ownReceipt);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
 for(HKEY k:{w.ownReceipt.h,w.effect.h,w.head.h}){
  w.result.site=k==w.ownReceipt.h?Site::receipt:k==w.effect.h?Site::effect:Site::head_write;
  rc=write(k,wanted);if(rc!=ERROR_SUCCESS){w.failStatus(rc);return;}
  r=rows(k,wanted);if(r!=Read::exact){w.fail(r==Read::conflict?r:Read::error);return;}
 }
 if(!emptyWithChildren(w.receipts.h,2)||!w.tx.outcome(outcome)||outcome!=TransactionOutcomeUndetermined||Clock::now()>=gate.deadline){w.fail(Read::error);return;}
 if(!w.closed()){w.result.end=End::uncertain;return;}
 w.result.site=Site::commit;
 if(!CommitTransaction(w.tx.h)){
  const DWORD e=GetLastError(), wantedConflict=ERROR_TRANSACTIONAL_CONFLICT;
  // Commit was attempted. Only known aborted outcome is admissible; no compensating rollback.
  if(!w.tx.outcome(outcome)||outcome!=TransactionOutcomeAborted||!w.tx.close()){w.result.end=End::uncertain;return;}
  w.result.end=e==wantedConflict?End::conflict_aborted:End::rejected;return;
 }
 if(!w.tx.outcome(outcome)||outcome!=TransactionOutcomeCommitted||!w.tx.close()){w.result.end=End::uncertain;return;}
 w.result.end=End::committed;
}
// Seed operation core: called only after admitted fresh dedicated name and
// exact held ordinary HKCU Software handle, nonce and token binding. It commits
// fixture state; no invocation authorized by this draft.
struct Seed {
 Tx tx; Key root,scope,head,receipts,effect,receipt,existing,softwareTx;
 bool closeKeys(){return closeAll({&existing,&receipt,&effect,&receipts,&head,&scope,&root,&softwareTx});}
 End abort(){
  if(!closeKeys()||!finishAbort(tx))return End::uncertain;
  return End::rejected;
 }
 End create(HKEY software,const Schema&s){
  if(!schema(s)||!software||!ordinary(software))return End::rejected;
  const Text path=rootName(s);
  LSTATUS check=RegOpenKeyExW(software,path.c_str(),REG_OPTION_OPEN_LINK,scanAccess,&existing.h);
  if(existing.h==software){existing.h=nullptr;return End::uncertain;}
  if(check!=ERROR_FILE_NOT_FOUND||existing.h){
   if(existing.h&&!existing.close())return End::uncertain;
   return End::rejected;
  }
  if(!tx.begin())return tx.liveHandle()?abort():End::rejected;
  DWORD o=0;if(!tx.outcome(o)||o!=TransactionOutcomeUndetermined)return abort();
  if(reopenTx(software,branchCreate,tx,softwareTx)!=ERROR_SUCCESS||
     fresh(softwareTx.h,path.c_str(),branchCreate,tx,root)!=ERROR_SUCCESS||
     fresh(root.h,L"Scope",branchCreate,tx,scope)!=ERROR_SUCCESS||
     fresh(scope.h,L"Head",leafWrite,tx,head)!=ERROR_SUCCESS||
     fresh(scope.h,L"Receipts",branchCreate,tx,receipts)!=ERROR_SUCCESS||
     fresh(scope.h,L"Effect",leafWrite,tx,effect)!=ERROR_SUCCESS||
     fresh(receipts.h,s.seed.c_str(),leafWrite,tx,receipt)!=ERROR_SUCCESS)return abort();
  const auto initial=row(s,L"1",s.seed,L"seed",L"none");
  for(HKEY k:{head.h,effect.h,receipt.h})if(write(k,initial)!=ERROR_SUCCESS||rows(k,initial)!=Read::exact)return abort();
  if(!emptyWithChildren(root.h,1)||!emptyWithChildren(scope.h,3)||!emptyWithChildren(receipts.h,1)||
     !tx.outcome(o)||o!=TransactionOutcomeUndetermined)return abort();
  if(!closeKeys())return End::uncertain;
  if(!CommitTransaction(tx.h)){
   if(!tx.outcome(o)||o!=TransactionOutcomeAborted||!tx.close())return End::uncertain;
   return End::rejected;
  }
  if(!tx.outcome(o)||o!=TransactionOutcomeCommitted||!tx.close())return End::uncertain;
  return End::committed;
 }
};

// Callable only by a future reviewed same-account controller. If unknown, the
// caller must retain fixture, workers, exact process and channel; no cleanup.
struct Pair {
 Worker a,b;Rendezvous gate;std::thread threadA,threadB;
 Pair():gate{}{}
 bool candidate(){const auto x=a.result.end,y=b.result.end;
  return a.result.issued&&b.result.issued&&
   ((x==End::committed&&(y==End::conflict_aborted||y==End::stale_aborted))||
    (y==End::committed&&(x==End::conflict_aborted||x==End::stale_aborted)));}
};
void compete(Pair&p,const Anchors&fixture,const Schema&s){
 if(!fixture.admittedFor(s)||!schema(s)){p.a.result.end=End::rejected;p.b.result.end=End::rejected;return;}
 p.gate.deadline=Clock::now()+std::chrono::seconds(10);
 auto run=[&](Worker&w,bool first){
  try{contender(w,first?p.b:p.a,p.gate,fixture,s,first);}
  catch(...){p.gate.stop.store(true,std::memory_order_release);w.result.end=End::uncertain;}
 };
 try{p.threadA=std::thread([&]{run(p.a,true);});p.threadB=std::thread([&]{run(p.b,false);});}
 catch(...){p.gate.stop.store(true,std::memory_order_release);
  if(!p.threadA.joinable())p.a.result.end=End::uncertain;
  if(!p.threadB.joinable())p.b.result.end=End::uncertain;
 }
 // Join may block if an OS operation does not return; the outer custody authority
 // must refuse/retain rather than force termination or interpret timeout as close.
 try{if(p.threadA.joinable())p.threadA.join();if(p.threadB.joinable())p.threadB.join();}
 catch(...){p.gate.stop.store(true,std::memory_order_release);for(;;)Sleep(10000);}

}
} // namespace; no executable entry; never linked or executed in this draft

// Shared entry admission only, not registry transaction/verification logic.
#include <windows.h>
#include <sddl.h>
#include <userenv.h>
#include <shlobj.h>
#include <tlhelp32.h>
#ifndef PSAPI_VERSION
#define PSAPI_VERSION 2
#endif
#include <psapi.h>
#include <array>
#include <string>
#include <vector>
#include <cstdio>
#include <cstdint>
#include <cstddef>
namespace entry {
using Text=std::wstring;
struct Handle {
 HANDLE h = nullptr;
 explicit Handle(HANDLE h_=nullptr):h(h_) {}
 ~Handle(){ if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
 Handle(const Handle&)=delete; Handle& operator=(const Handle&)=delete;
 bool close(){ if(!h||h==INVALID_HANDLE_VALUE)return true; if(!CloseHandle(h))return false;h=nullptr;return true; }
};
bool eq(const Text&a,const Text&b){
 return CompareStringOrdinal(a.c_str(),static_cast<int>(a.size()),b.c_str(),static_cast<int>(b.size()),TRUE)==CSTR_EQUAL;
}
bool parsePid(const Text&s,DWORD&pid){
 if(s.empty()||s.size()>10||s[0]==L'0')return false;
 uint64_t n=0;for(wchar_t c:s){if(c<L'0'||c>L'9')return false;n=n*10+(c-L'0'); if(n>0x7fffffff)return false;}
 pid=static_cast<DWORD>(n);return pid!=0;
}
bool processPath(HANDLE h,Text&out){
 std::array<wchar_t,32768>p{};DWORD n=static_cast<DWORD>(p.size());
 if(!QueryFullProcessImageNameW(h,0,p.data(),&n)||n==0||n>=p.size())return false;
 out.assign(p.data(),n);return true;
}
bool ownImage(Text&out){
 std::array<wchar_t,32768>p{};DWORD n=GetModuleFileNameW(nullptr,p.data(),static_cast<DWORD>(p.size()));
 if(n==0||n>=p.size())return false;out.assign(p.data(),n);return true;
}
struct ImageFacts {
 DWORD volume=0,high=0,low=0,sizeHigh=0,sizeLow=0;
 Text mapped,finalName;
};
bool selfImageFacts(HANDLE file,ImageFacts&facts){
 BY_HANDLE_FILE_INFORMATION f{};
 if(!GetFileInformationByHandle(file,&f)||f.nNumberOfLinks!=1||
  (f.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
  (!f.nFileIndexHigh&&!f.nFileIndexLow))return false;
 std::array<wchar_t,32768>mapped{},finalName{};
 const HMODULE module=GetModuleHandleW(nullptr);if(!module)return false;
 DWORD a=K32GetMappedFileNameW(GetCurrentProcess(),reinterpret_cast<LPVOID>(module),mapped.data(),static_cast<DWORD>(mapped.size()));
 DWORD b=GetFinalPathNameByHandleW(file,finalName.data(),static_cast<DWORD>(finalName.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
 if(!a||a>=mapped.size()||!b||b>=finalName.size())return false;
 facts.mapped.assign(mapped.data(),a);facts.finalName.assign(finalName.data(),b);
 if(facts.mapped.rfind(L"\\Device\\",0)!=0||!eq(facts.mapped,facts.finalName))return false;
 facts.volume=f.dwVolumeSerialNumber;facts.high=f.nFileIndexHigh;facts.low=f.nFileIndexLow;
 facts.sizeHigh=f.nFileSizeHigh;facts.sizeLow=f.nFileSizeLow;
 return facts.sizeHigh==0&&facts.sizeLow>=256&&facts.sizeLow<=1024*1024;
}
bool sameImageFacts(const ImageFacts&a,const ImageFacts&b){
 return a.volume==b.volume&&a.high==b.high&&a.low==b.low&&a.sizeHigh==b.sizeHigh&&a.sizeLow==b.sizeLow&&
  eq(a.mapped,b.mapped)&&eq(a.finalName,b.finalName);
}
enum class Query { ok, size_api, size_len, read_api, read_len };
Query tokenUserInfo(HANDLE token,std::vector<BYTE>&v,DWORD&actual){
 DWORD n=0;SetLastError(ERROR_SUCCESS);
 if(GetTokenInformation(token,TokenUser,nullptr,0,&n)||GetLastError()!=ERROR_INSUFFICIENT_BUFFER)return Query::size_api;
 if(n==0||n>65536)return Query::size_len;
 v.resize(n);actual=0;
 if(!GetTokenInformation(token,TokenUser,v.data(),n,&actual))return Query::read_api;
 return actual<=n?Query::ok:Query::read_len;
}
const char* userQueryReason(Query q,bool self){
 switch(q){
  case Query::size_api:return self?"ou-size-api":"pu-size-api";
  case Query::size_len:return self?"ou-size-len":"pu-size-len";
  case Query::read_api:return self?"ou-read-api":"pu-read-api";
  case Query::read_len:return self?"ou-read-len":"pu-read-len";
  default:return nullptr;
 }
}
// TOKEN_ELEVATION is one fixed DWORD. Previous NULL/0 sizing was actually refused
// while this documented exact-size operation succeeded on the same held ordinary token.
static_assert(sizeof(TOKEN_ELEVATION)==sizeof(DWORD),"Fixed elevation record must be one DWORD");
const char* fixedElevation(HANDLE token,bool self,TOKEN_ELEVATION&fixed){
 DWORD got=0;
 if(!GetTokenInformation(token,TokenElevation,&fixed,static_cast<DWORD>(sizeof(fixed)),&got))
  return self?"oe-read-api":"pe-read-api";
 if(got!=sizeof(fixed))return self?"oe-read-len":"pe-read-len";
 return nullptr;
}
const char* validatedUserSid(const std::vector<BYTE>&v,DWORD actual,bool self,PSID&sid){
 // Diagnostic bounds hardening before IsValidSid / GetLengthSid; retain exactly the SID equality test.
 if(v.size()<sizeof(TOKEN_USER)||actual<sizeof(TOKEN_USER)||actual>v.size())return self?"ou-meta-len":"pu-meta-len";
 const auto* user=reinterpret_cast<const TOKEN_USER*>(v.data());
 sid=user->User.Sid;
 const uintptr_t base=reinterpret_cast<uintptr_t>(v.data()),p=reinterpret_cast<uintptr_t>(sid);
 if(!sid||p<base||p%alignof(DWORD)!=0||p-base>actual||
    actual-(p-base)<offsetof(SID,SubAuthority))return self?"ou-sid-range":"pu-sid-range";
 if(!IsValidSid(sid))return self?"ou-sid-valid":"pu-sid-valid";
 const DWORD size=GetLengthSid(sid);
 if(size<offsetof(SID,SubAuthority)||size>actual-(p-base))return self?"ou-sid-size":"pu-sid-size";
 return nullptr;
}
const char* ordinarySameUser(HANDLE parent){
 HANDLE a=nullptr,b=nullptr;
 if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&a)||!a||a==INVALID_HANDLE_VALUE)return "own-token-open";
 Handle ah(a);
 if(!OpenProcessToken(parent,TOKEN_QUERY,&b)||!b||b==INVALID_HANDLE_VALUE)return "par-token-open";
 Handle bh(b);
 std::vector<BYTE>au,bu;DWORD auActual=0,buActual=0;TOKEN_ELEVATION ae{},be{};
 Query q=tokenUserInfo(a,au,auActual);
 if(const char* reason=userQueryReason(q,true))return reason;
 q=tokenUserInfo(b,bu,buActual);
 if(const char* reason=userQueryReason(q,false))return reason;
 if(const char* reason=fixedElevation(a,true,ae))return reason;
 if(const char* reason=fixedElevation(b,false,be))return reason;
 PSID own=nullptr,other=nullptr;
 if(const char* reason=validatedUserSid(au,auActual,true,own))return reason;
 if(const char* reason=validatedUserSid(bu,buActual,false,other))return reason;
 if(!EqualSid(own,other))return "sid-not-equal";
 if(ae.TokenIsElevated)return "own-elevated";
 if(be.TokenIsElevated)return "par-elevated";
 if(!ah.close())return "own-token-close";
 if(!bh.close())return "par-token-close";
 return nullptr;
}

bool exactSid(HANDLE process,const Text&expected,Text*profile){
 HANDLE raw=nullptr;
 if(!OpenProcessToken(process,TOKEN_QUERY,&raw)||!raw||raw==INVALID_HANDLE_VALUE)return false;
 Handle token(raw);std::vector<BYTE>buf;DWORD got=0;
 if(tokenUserInfo(raw,buf,got)!=Query::ok)return false;
 PSID sid=nullptr;if(validatedUserSid(buf,got,true,sid))return false;
 LPWSTR stringSid=nullptr;
 if(!ConvertSidToStringSidW(sid,&stringSid)||!stringSid)return false;
 const Text actual=stringSid; if(LocalFree(stringSid)!=nullptr||actual!=expected)return false;
 if(profile){
  DWORD n=32768;std::array<wchar_t,32768> p{};
  if(!GetUserProfileDirectoryW(raw,p.data(),&n)||n==0||n>p.size())return false;
  PWSTR known=nullptr;
  HRESULT r=SHGetKnownFolderPath(FOLDERID_Profile,0,nullptr,&known);
  if(FAILED(r)||!known){if(known)CoTaskMemFree(known);return false;}
  Text k=known;CoTaskMemFree(known);
  *profile=p.data();if(profile->empty()||!eq(*profile,k))return false;
 }
 return token.close();
}
bool exactParent(DWORD pid,HANDLE h,const Text&wanted){
 if(WaitForSingleObject(h,0)!=WAIT_TIMEOUT)return false;
 Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
 if(!snap.h||snap.h==INVALID_HANDLE_VALUE)return false;
 PROCESSENTRY32W e{};e.dwSize=sizeof(e);if(!Process32FirstW(snap.h,&e))return false;
 bool matched=false;
 do{if(e.th32ProcessID==GetCurrentProcessId()){if(matched||e.th32ParentProcessID!=pid)return false;matched=true;}}while(Process32NextW(snap.h,&e));
 if(GetLastError()!=ERROR_NO_MORE_FILES||!matched||!snap.close())return false;
 Text actual;if(!processPath(h,actual)||!eq(actual,wanted)||ordinarySameUser(h)!=nullptr)return false;
 return WaitForSingleObject(h,0)==WAIT_TIMEOUT;
}
bool noLink(HKEY k){DWORD t=0,n=0;return RegQueryValueExW(k,L"SymbolicLinkValue",nullptr,&t,nullptr,&n)==ERROR_FILE_NOT_FOUND;}
struct LoadedHive {
 HKEY user=nullptr,software=nullptr;
 bool open(const Text&sid,bool writes){
  // Explicit own canonical SID under HKEY_USERS; no RegOpenCurrentUser/.Default fallback.
  constexpr REGSAM read=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY;
  LSTATUS r=RegOpenKeyExW(HKEY_USERS,sid.c_str(),REG_OPTION_OPEN_LINK,read,&user);
  if(r!=ERROR_SUCCESS||!user||user==HKEY_USERS||!noLink(user))return false;
  r=RegOpenKeyExW(user,L"Software",REG_OPTION_OPEN_LINK,read|(writes?KEY_CREATE_SUB_KEY:0),&software);
  return r==ERROR_SUCCESS&&software&&software!=user&&software!=HKEY_USERS&&noLink(software);
 }
 bool close(){
  if(software){if(software==user||software==HKEY_USERS||RegCloseKey(software)!=ERROR_SUCCESS)return false;software=nullptr;}
  if(user){if(user==HKEY_USERS||RegCloseKey(user)!=ERROR_SUCCESS)return false;user=nullptr;}
  return true;
 }
};
struct Admission {
 Handle parent,selfPin;
 ImageFacts imageFacts{};
 Text sid,mode,nonce,install,seed,a,b;
 LoadedHive hive;
 bool admit(int argc,wchar_t**argv,const Text&basename){
  // Exact controller-private argument family, no key/path operation endpoint.
  if(argc!=11)return false;
  DWORD pid=0;if(!parsePid(argv[1],pid))return false;
  sid=argv[2];const Text parentExe=argv[3],expectedProfile=argv[4];
  mode=argv[5];nonce=argv[6];install=argv[7];seed=argv[8];a=argv[9];b=argv[10];
  if(sid.size()>128||sid.rfind(L"S-1-5-21-",0)!=0||sid.find_first_not_of(L"S-0123456789")!=Text::npos||
     parentExe.size()>1024||expectedProfile.size()>1024)return false;
  parent.h=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid);
  if(!parent.h||!exactParent(pid,parent.h,parentExe))return false;
  Text profile;
  if(!exactSid(GetCurrentProcess(),sid,&profile)||!exactSid(parent.h,sid,nullptr)||!eq(profile,expectedProfile))return false;
  Text own;if(!ownImage(own)||own.size()<=basename.size()+1||!eq(own.substr(own.size()-basename.size()-1),L"\\"+basename))return false;
  selfPin.h=CreateFileW(own.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  if(!selfPin.h||selfPin.h==INVALID_HANDLE_VALUE||!selfImageFacts(selfPin.h,imageFacts))return false;
  // Parent independently checks exact spawned child token/image before releasing GO.
  char gate[64]{};if(!std::fgets(gate,sizeof(gate),stdin)||std::string(gate)!="GO_HUB_KTM_FIXTURE_V1\n")return false;
  if(std::fgetc(stdin)!=EOF||std::ferror(stdin))return false;
  return WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT;
 }
 bool readyHive(bool writes){return hive.open(sid,writes);}
 bool close(){
  ImageFacts after{};
  if(!hive.close()||!selfImageFacts(selfPin.h,after)||!sameImageFacts(imageFacts,after)||
     WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT)return false;
  return selfPin.close()&&parent.close();
 }
};
[[noreturn]] void park(){for(;;)Sleep(10000);}
int output(const char*s,int code){if(std::fputs(s,stdout)==EOF||std::fflush(stdout)!=0)park();return code;}
}

int wmain(int argc,wchar_t**argv){
 using namespace hub_ktm_fixture;
 entry::Admission admitted;
 try{if(!admitted.admit(argc,argv,L"ktm-fixture.exe"))entry::park();}catch(...){entry::park();}
 Schema s{admitted.nonce,admitted.install,admitted.seed,admitted.a,admitted.b};
 if(!schema(s)||(admitted.mode!=L"seed"&&admitted.mode!=L"pair"))entry::park();
 try{if(!admitted.readyHive(admitted.mode==L"seed"))entry::park();}catch(...){entry::park();}
 if(admitted.mode==L"seed"){
  Seed seed;End end=End::uncertain;try{end=seed.create(admitted.hive.software,s);}catch(...){entry::park();}
  if(end==End::uncertain||!admitted.close())entry::park();
  if(end!=End::committed)return entry::output("seed-refused",1);
  return entry::output("seed-committed",0);
 }
 Anchors anchors;
 bool opened=false;try{opened=anchors.open(admitted.hive.software,s);}catch(...){entry::park();}
 if(!opened){
  if(!anchors.close()||!admitted.close())entry::park();
  return entry::output("pair-admission-refused",1);
 }
 Pair p;try{compete(p,anchors,s);}catch(...){entry::park();}
 if(p.threadA.joinable()||p.threadB.joinable())entry::park();
 const End a=p.a.result.end,b=p.b.result.end;
 if(a==End::unused||b==End::unused||a==End::uncertain||b==End::uncertain)entry::park();
 if(!anchors.close()||!admitted.close())entry::park();
 if(!p.candidate()){
  if(a==End::committed&&b==End::committed)return entry::output("pair-both-committed",1);
  if(a!=End::committed&&b!=End::committed)return entry::output("pair-no-winner",1);
  return entry::output("pair-unqualified",1);
 }
 // Both compared status comes only from exact seed comparisons; active UOW
 // overlap alone never advertised as kernel-level contention.
 const bool both=p.a.result.compared&&p.b.result.compared;
 const bool winnerA=a==End::committed;
 const Result&loser=winnerA?p.b.result:p.a.result;
 if(loser.end==End::stale_aborted)return entry::output(winnerA?"a-stale":"b-stale",0);
 const char* site=nullptr;
 switch(loser.site){
  case Site::ancestor:site="ancestor";break;
  case Site::head_open:site="head-open";break;
  case Site::head_read:site="head-read";break;
  case Site::head_write:site="head-write";break;
  case Site::effect:site="effect";break;
  case Site::receipt:site="receipt";break;
  case Site::commit:site="commit";break;
 }
 if(!site)entry::park();
 const std::string marker=std::string(winnerA?"a-conflict-":"b-conflict-")+site+(both?"-both":"-one");
 return entry::output(marker.c_str(),0);
}
