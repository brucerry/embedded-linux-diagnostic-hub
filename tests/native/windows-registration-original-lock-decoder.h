#ifndef HUB_WINDOWS_ORIGINAL_SETUP_LOCK_DECODER_H
#define HUB_WINDOWS_ORIGINAL_SETUP_LOCK_DECODER_H
// Source-only decoder for the exact original Windows Setup lock JSON.
// No acquisition, registry, process, crypto, file IO, or authority. The
// verified original direct worker and selected physical root are external.
#include <cstdint>
#include <initializer_list>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

namespace hub_original_setup_lock {
static_assert(sizeof(wchar_t)==2,"Windows UTF-16 code units required");
inline constexpr std::size_t MaxRaw=16384;
inline constexpr std::uint64_t MaxSafeInteger=9007199254740991ULL;
struct OriginalLock {
 std::wstring product,root,token,executable,createdAt,title;
 std::uint32_t pid=0;
 std::uint64_t birthFileTime=0; // exact UTC DateTime "o" to Windows 100ns ticks
 std::int64_t handle=0; // historical HWND metadata, never a capability
 bool visible=false,minimized=false;
 std::optional<std::wstring> version; // PS ProductVersion may be null
 std::string raw;
};
namespace detail {
inline bool isHigh(std::uint32_t v){return v>=0xd800U&&v<=0xdbffU;}
inline bool isLow(std::uint32_t v){return v>=0xdc00U&&v<=0xdfffU;}
inline bool isDigit(wchar_t c){return c>=L'0'&&c<=L'9';}
inline bool isLetter(wchar_t c){
 return (c>=L'A'&&c<=L'Z')||(c>=L'a'&&c<=L'z');
}
inline bool uuid4(std::wstring_view s){
 if(s.size()!=36||s[14]!=L'4'||std::wstring_view(L"89ab").find(s[19])==std::wstring_view::npos)return false;
 for(std::size_t i=0;i<s.size();++i){
  const auto c=s[i];
  if(i==8||i==13||i==18||i==23){if(c!=L'-')return false;}
  else if(!isDigit(c)&&!(c>=L'a'&&c<=L'f'))return false;
 }
 return true;
}
// Lexical shape only. No path normalization, device aliases, filesystem,
// same-home, source or actual namespace claim. Exact original reviewed root
// and native image spelling must independently match the live admission.
inline bool localPathField(std::wstring_view s,std::size_t bound){
 if(s.size()<4||s.size()>bound||!isLetter(s[0])||s[1]!=L':'||s[2]!=L'\\')return false;
 std::size_t componentStart=3;
 for(std::size_t i=3;i<s.size();++i){
  if(s[i]==L'\\'){
   if(i==componentStart||s[i-1]==L'.'||s[i-1]==L' ')return false;
   componentStart=i+1;continue;
  }
  const auto cp=static_cast<std::uint32_t>(s[i]);
  if(cp<0x20U||cp==0x7fU||cp>0xffffU||s[i]==L'/'||s[i]==L':'||s[i]==L'<'||
    s[i]==L'>'||s[i]==L'|'||s[i]==L'?'||s[i]==L'*'||s[i]==L'"')return false;
  if(isHigh(cp)){
   if(++i>=s.size()||!isLow(static_cast<std::uint32_t>(s[i])))return false;
  }else if(isLow(cp))return false;
 }
 return componentStart<s.size()&&s.back()!=L'.'&&s.back()!=L' ';
}
inline bool leap(unsigned y){return y%4==0&&(y%100!=0||y%400==0);}
inline std::uint64_t daysBeforeYear(unsigned y){
 const auto n=static_cast<std::uint64_t>(y-1);
 return 365*n+n/4-n/100+n/400;
}
inline bool decimal(std::wstring_view s,std::size_t p,std::size_t n,unsigned& out){
 if(p>s.size()||n>s.size()-p||!n)return false;
 unsigned v=0;
 for(std::size_t i=0;i<n;++i){
  if(!isDigit(s[p+i]))return false;
  v=v*10+static_cast<unsigned>(s[p+i]-L'0');
 }
 out=v;return true;
}
inline bool utcFileTime(std::wstring_view s,std::uint64_t& out){
 // .NET DateTime.ToUniversalTime().ToString("o"): 7 fractions and Z.
 // Calendar validation and exact integer arithmetic, no local-time parse.
 if(s.size()!=28||s[4]!=L'-'||s[7]!=L'-'||s[10]!=L'T'||s[13]!=L':'||
    s[16]!=L':'||s[19]!=L'.'||s[27]!=L'Z')return false;
 unsigned y=0,m=0,d=0,h=0,min=0,sec=0,frac=0;
 if(!decimal(s,0,4,y)||!decimal(s,5,2,m)||!decimal(s,8,2,d)||
    !decimal(s,11,2,h)||!decimal(s,14,2,min)||!decimal(s,17,2,sec)||
    !decimal(s,20,7,frac)||y<1601||y>9999||m<1||m>12||d<1||
    h>23||min>59||sec>59)return false;
 constexpr unsigned monthDays[]={31,28,31,30,31,30,31,31,30,31,30,31};
 const auto md=monthDays[m-1]+(m==2&&leap(y)?1U:0U);
 if(d>md)return false;
 auto days=daysBeforeYear(y)-daysBeforeYear(1601);
 for(unsigned k=1;k<m;++k)days+=monthDays[k-1]+(k==2&&leap(y)?1U:0U);
 days+=d-1;
 constexpr std::uint64_t ticksPerSecond=10000000ULL;
 const auto seconds=days*86400ULL+static_cast<std::uint64_t>(h)*3600ULL+
   static_cast<std::uint64_t>(min)*60ULL+sec;
 // y <= 9999 guarantees this fits uint64- and signed DateTime/FILETIME range.
 const auto ticks=seconds*ticksPerSecond+frac;
 if(!ticks)return false; // no actual current setup process at the FILETIME epoch
 out=ticks;return true;
}
class Cursor final {
 std::string_view raw_;std::size_t at_=0;
 bool next(std::uint32_t& v){
  if(at_==raw_.size())return false;
  v=static_cast<unsigned char>(raw_[at_++]);return true;
 }
 bool scalar(std::uint32_t first,std::uint32_t& cp){
  if(first<=0x7fU){cp=first;return true;}
  unsigned count=0;std::uint32_t low=0;
  if(first>=0xc2U&&first<=0xdfU){cp=first&0x1fU;count=1;low=0x80U;}
  else if(first>=0xe0U&&first<=0xefU){cp=first&0x0fU;count=2;low=0x800U;}
  else if(first>=0xf0U&&first<=0xf4U){cp=first&7U;count=3;low=0x10000U;}
  else return false;
  for(unsigned i=0;i<count;++i){
   std::uint32_t b=0;if(!next(b)||b<0x80U||b>0xbfU)return false;
   cp=(cp<<6)|(b&0x3fU);
  }
  return cp>=low&&cp<=0x10ffffU&&!isHigh(cp)&&!isLow(cp);
 }
 static bool appendUnit(std::wstring& s,std::uint32_t cp,std::size_t limit){
  if(s.size()>=limit||cp>0xffffU)return false;
  s.push_back(static_cast<wchar_t>(cp));return true;
 }
 static bool appendScalar(std::wstring& s,std::uint32_t cp,std::size_t limit){
  if(cp<=0xffffU)return appendUnit(s,cp,limit);
  if(s.size()>limit||limit-s.size()<2)return false;
  cp-=0x10000U;
  return appendUnit(s,0xd800U+(cp>>10),limit)&&appendUnit(s,0xdc00U+(cp&0x3ffU),limit);
 }
 static int hex(std::uint32_t c){
  if(c>='0'&&c<='9')return static_cast<int>(c-'0');
  if(c>='a'&&c<='f')return static_cast<int>(c-'a'+10U);
  if(c>='A'&&c<='F')return static_cast<int>(c-'A'+10U);
  return -1;
 }
 bool escape(std::uint32_t& cp){
  std::uint32_t c=0;if(!next(c))return false;
  switch(c){
   case '"':case '\\':case '/':cp=c;return true;
   case 'b':cp=8;return true;case 'f':cp=12;return true;
   case 'n':cp=10;return true;case 'r':cp=13;return true;case 't':cp=9;return true;
   case 'u':
    cp=0;
    for(unsigned i=0;i<4;++i){
     if(!next(c))return false;
     const int v=hex(c);if(v<0)return false;
     cp=(cp<<4)|static_cast<std::uint32_t>(v);
    }
    return true;
   default:return false;
  }
 }
public:
 explicit Cursor(std::string_view raw):raw_(raw){}
 bool take(std::string_view t){
  if(t.size()>raw_.size()-at_||raw_.substr(at_,t.size())!=t)return false;
  at_+=t.size();return true;
 }
 bool ended()const{return at_==raw_.size();}
 bool text(std::wstring& out,std::size_t limit){
  if(!take("\""))return false;
  std::wstring s;
  while(at_<raw_.size()){
   std::uint32_t b=0,cp=0;if(!next(b))return false;
   if(b=='"'){out=std::move(s);return true;}
   if(b=='\\'){
    // JSON.stringify escapes controls and isolated UTF16 surrogate units.
    // Decode exactly into units; full canonical re-encode rejects unnecessary
    // escapes, escape-case variants or escaped valid surrogate pairs.
    if(!escape(cp)||!appendUnit(s,cp,limit))return false;
   }else{
    if(b<0x20U||!scalar(b,cp)||!appendScalar(s,cp,limit))return false;
   }
  }
  return false;
 }
 bool boolean(bool& out){
  if(take("true")){out=true;return true;}
  if(take("false")){out=false;return true;}
  return false;
 }
 bool integer(std::int64_t& out){
  const bool negative=take("-");
  if(at_==raw_.size()||raw_[at_]<'0'||raw_[at_]>'9')return false;
  if(raw_[at_]=='0'){
   ++at_;
   if(negative||(at_<raw_.size()&&raw_[at_]>='0'&&raw_[at_]<='9'))return false;
   out=0;return true;
  }
  std::uint64_t v=0;
  while(at_<raw_.size()&&raw_[at_]>='0'&&raw_[at_]<='9'){
   const auto d=static_cast<unsigned>(raw_[at_]-'0');
   if(v>(MaxSafeInteger-d)/10)return false;
   v=v*10+d;++at_;
  }
  out=negative?-static_cast<std::int64_t>(v):static_cast<std::int64_t>(v);
  return true;
 }
};
inline void appendUtf8(std::string& s,std::uint32_t cp){
 if(cp<=0x7fU)s.push_back(static_cast<char>(cp));
 else if(cp<=0x7ffU){
  s.push_back(static_cast<char>(0xc0U|(cp>>6)));
  s.push_back(static_cast<char>(0x80U|(cp&0x3fU)));
 }else if(cp<=0xffffU){
  s.push_back(static_cast<char>(0xe0U|(cp>>12)));
  s.push_back(static_cast<char>(0x80U|((cp>>6)&0x3fU)));
  s.push_back(static_cast<char>(0x80U|(cp&0x3fU)));
 }else{
  s.push_back(static_cast<char>(0xf0U|(cp>>18)));
  s.push_back(static_cast<char>(0x80U|((cp>>12)&0x3fU)));
  s.push_back(static_cast<char>(0x80U|((cp>>6)&0x3fU)));
  s.push_back(static_cast<char>(0x80U|(cp&0x3fU)));
 }
}
inline void appendU4(std::string& s,std::uint32_t cp){
 constexpr char digits[]="0123456789abcdef";
 s+="\\u";
 for(unsigned shift:{12U,8U,4U,0U})s.push_back(digits[(cp>>shift)&15U]);
}
inline void appendString(std::string& s,std::wstring_view v){
 s.push_back('"');
 for(std::size_t i=0;i<v.size();++i){
  auto cp=static_cast<std::uint32_t>(v[i]);
  if(isHigh(cp)&&i+1<v.size()&&isLow(static_cast<std::uint32_t>(v[i+1]))){
   cp=0x10000U+((cp-0xd800U)<<10)+(static_cast<std::uint32_t>(v[++i])-0xdc00U);
   appendUtf8(s,cp);continue;
  }
  switch(cp){
   case '"':s+="\\\"";break;case '\\':s+="\\\\";break;
   case 8:s+="\\b";break;case 12:s+="\\f";break;case 10:s+="\\n";break;
   case 13:s+="\\r";break;case 9:s+="\\t";break;
   default:
    if(cp<0x20U||isHigh(cp)||isLow(cp))appendU4(s,cp);
    else appendUtf8(s,cp);
    break;
  }
 }
 s.push_back('"');
}
inline std::string encode(const OriginalLock& x){
 std::string out="{\"product\":";
 appendString(out,x.product);out+=",\"root\":";
 appendString(out,x.root);out+=",\"token\":";
 appendString(out,x.token);out+=",\"pid\":"+std::to_string(x.pid)+",\"executable\":";
 appendString(out,x.executable);out+=",\"createdAt\":";
 appendString(out,x.createdAt);out+=",\"handle\":"+std::to_string(x.handle)+",\"visible\":";
 out+=x.visible?"true":"false";out+=",\"minimized\":";
 out+=x.minimized?"true":"false";out+=",\"title\":";
 appendString(out,x.title);out+=",\"version\":";
 if(x.version)appendString(out,*x.version);else out+="null";
 out.push_back('}');return out;
}
} // namespace detail

inline std::optional<OriginalLock> decodeExactOriginalLock(std::string_view raw){
 if(raw.empty()||raw.size()>MaxRaw)return std::nullopt;
 try{
  detail::Cursor c(raw);OriginalLock x{};std::int64_t pid=0;
  if(!c.take("{\"product\":")||!c.text(x.product,64)||x.product!=L"dev.diagnostichub.desktop"||
    !c.take(",\"root\":")||!c.text(x.root,240)||!detail::localPathField(x.root,240)||
    !c.take(",\"token\":")||!c.text(x.token,36)||!detail::uuid4(x.token)||
    !c.take(",\"pid\":")||!c.integer(pid)||pid<1||pid>4294967295LL||
    !c.take(",\"executable\":")||!c.text(x.executable,32767)||
    !detail::localPathField(x.executable,32767)||
    !c.take(",\"createdAt\":")||!c.text(x.createdAt,28)||!detail::utcFileTime(x.createdAt,x.birthFileTime)||
    !c.take(",\"handle\":")||!c.integer(x.handle)||
    !c.take(",\"visible\":")||!c.boolean(x.visible)||
    !c.take(",\"minimized\":")||!c.boolean(x.minimized)||
    !c.take(",\"title\":")||!c.text(x.title,MaxRaw)||
    !c.take(",\"version\":"))return std::nullopt;
  x.pid=static_cast<std::uint32_t>(pid);
  if(!c.take("null")){
   std::wstring v;if(!c.text(v,MaxRaw))return std::nullopt;
   x.version.emplace(std::move(v));
  }
  if(!c.take("}")||!c.ended())return std::nullopt;
  const auto encoded=detail::encode(x);
  if(std::string_view(encoded)!=raw)return std::nullopt;
  x.raw=std::string(raw);return x;
 }catch(...){return std::nullopt;}
}
// Exact comparison to independently admitted actual direct worker and
// reviewed canonical root. Metadata title/version/window state is preserved,
// historical and never queried/used as a HANDLE or authority. FILETIME
// scalar must come from live held actual worker, not the incoming wire.
inline bool matchesIndependentOriginalLock(const OriginalLock& x,std::string_view heldRaw,
 std::wstring_view reviewedRoot,std::wstring_view mintedToken,std::uint32_t actualPid,
 std::wstring_view actualImage,std::uint64_t actualBirthFileTime){
 return x.product==L"dev.diagnostichub.desktop"&&std::string_view(x.raw)==heldRaw&&
   std::wstring_view(x.root)==reviewedRoot&&std::wstring_view(x.token)==mintedToken&&x.pid==actualPid&&
   std::wstring_view(x.executable)==actualImage&&x.birthFileTime==actualBirthFileTime&&actualBirthFileTime!=0;
}
} // namespace hub_original_setup_lock
#endif
